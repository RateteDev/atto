// ブラウザ・Android WebView 共通の録音部品。Meply の AudioWorklet 録音方式を踏襲し、
// 止めたときに 16kHz・モノラル・16bit リトルエンディアンの生PCMを返す。
import { VOICE_LEVEL_INTERVAL_MS, VOICE_MAX_RECORD_MS, VOICE_MIN_RECORD_MS, VOICE_SAMPLE_RATE } from "@atto/shared/voice";

export class VoiceStartError extends Error {}

export type VoiceRecording = {
  /** 録音を止めて生PCMを返す。短すぎる・録れていないときはnull。 */
  stop: () => Promise<Uint8Array<ArrayBuffer> | null>;
  /** 録音を止めて捨てる。 */
  cancel: () => void;
};

/** マイクと AudioWorklet は安全なコンテキスト（HTTPS か localhost）でのみ使える。 */
export function canRecordVoice(): boolean {
  return (
    window.isSecureContext &&
    typeof navigator.mediaDevices?.getUserMedia === "function" &&
    typeof AudioWorkletNode === "function" &&
    typeof OfflineAudioContext === "function"
  );
}

const WORKLET_SOURCE = `
const BATCH_SAMPLES = 2048;
class AttoPcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.batch = new Float32Array(BATCH_SAMPLES);
    this.filled = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    let offset = 0;
    while (offset < channel.length) {
      const count = Math.min(channel.length - offset, BATCH_SAMPLES - this.filled);
      this.batch.set(channel.subarray(offset, offset + count), this.filled);
      this.filled += count;
      offset += count;
      if (this.filled === BATCH_SAMPLES) {
        this.port.postMessage(this.batch, [this.batch.buffer]);
        this.batch = new Float32Array(BATCH_SAMPLES);
        this.filled = 0;
      }
    }
    return true;
  }
}
registerProcessor("atto-pcm-capture", AttoPcmCapture);
`;

function startFailure(error: unknown): VoiceStartError {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return new VoiceStartError("マイクの許可が必要です");
  }
  if (name === "NotFoundError") {
    return new VoiceStartError("マイクが見つかりません");
  }
  return new VoiceStartError("録音を始められません");
}

export async function startVoiceRecording(handlers: {
  onLevel: (peak: number) => void;
  onLimit: () => void;
}): Promise<VoiceRecording> {
  let rate = 0;
  const chunks: Float32Array<ArrayBuffer>[] = [];
  let frames = 0;
  let peak = 0;
  let limited = false;
  let context: AudioContext | null = null;
  let stream: MediaStream | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let capture: AudioWorkletNode | null = null;
  let workletUrl: string | null = null;
  let meter: number | undefined;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    window.clearInterval(meter);
    if (capture) capture.port.onmessage = null;
    for (const node of [source, capture]) {
      try {
        node?.disconnect();
      } catch {
        // 未接続のノードは無視する。
      }
    }
    for (const track of stream?.getTracks() ?? []) track.stop();
    if (workletUrl) URL.revokeObjectURL(workletUrl);
    void context?.close().catch(() => {});
  };

  try {
    context = new AudioContext();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "application/javascript" }));
    await context.audioWorklet.addModule(workletUrl);
    await context.resume();
    rate = context.sampleRate;
    const maxFrames = Math.floor((VOICE_MAX_RECORD_MS / 1000) * rate);
    source = context.createMediaStreamSource(stream);
    capture = new AudioWorkletNode(context, "atto-pcm-capture", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(capture).connect(mute).connect(context.destination);
    capture.port.onmessage = (event: MessageEvent<Float32Array<ArrayBuffer>>) => {
      if (frames >= maxFrames) return;
      const chunk = event.data.subarray(0, maxFrames - frames);
      chunks.push(chunk);
      frames += chunk.length;
      for (const sample of chunk) peak = Math.max(peak, Math.abs(sample));
      if (frames >= maxFrames && !limited) {
        limited = true;
        handlers.onLimit();
      }
    };
    meter = window.setInterval(() => {
      handlers.onLevel(Math.min(1, peak));
      peak = 0;
    }, VOICE_LEVEL_INTERVAL_MS);
  } catch (error) {
    close();
    throw error instanceof VoiceStartError ? error : startFailure(error);
  }

  return {
    async stop() {
      close();
      if ((frames / rate) * 1000 < VOICE_MIN_RECORD_MS) return null;
      try {
        return await toPcm(chunks, frames, rate);
      } finally {
        chunks.length = 0;
      }
    },
    cancel() {
      close();
      chunks.length = 0;
    },
  };
}

async function toPcm(chunks: readonly Float32Array<ArrayBuffer>[], frames: number, rate: number): Promise<Uint8Array<ArrayBuffer>> {
  const offline = new OfflineAudioContext(1, Math.ceil((frames * VOICE_SAMPLE_RATE) / rate), VOICE_SAMPLE_RATE);
  const buffer = offline.createBuffer(1, frames, rate);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.copyToChannel(chunk, 0, offset);
    offset += chunk.length;
  }
  const player = offline.createBufferSource();
  player.buffer = buffer;
  player.connect(offline.destination);
  player.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  const pcm = new Uint8Array(samples.length * 2);
  const view = new DataView(pcm.buffer);
  for (const [index, sample] of samples.entries()) {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(index * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return pcm;
}
