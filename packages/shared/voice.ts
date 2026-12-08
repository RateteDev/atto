// 音声入力の定数と共通の変換。画面・サーバーが同じ標本化周波数と長さの上限を共有する。

/** 録音してサーバーへ送る生PCMの標本化周波数（Hz、モノラル・16bit リトルエンディアン）。 */
export const VOICE_SAMPLE_RATE = 16_000;
export const VOICE_MAX_RECORD_MS = 60_000;
/** これより短い録音は誤タップとして捨てる。 */
export const VOICE_MIN_RECORD_MS = 350;
/** 録音中の波形を更新する間隔（ms）。 */
export const VOICE_LEVEL_INTERVAL_MS = 80;
/** 無音とみなす床のデシベル。静かな部屋の環境音（約-55〜-60dB）を無音側に残す。 */
export const VOICE_LEVEL_FLOOR_DB = -55;
/** 16kHz * 2 bytes/sample * 60s = 1,920,000 bytes + 余裕。 */
export const VOICE_MAX_PCM_BYTES = VOICE_SAMPLE_RATE * 2 * (VOICE_MAX_RECORD_MS / 1000) + 4096;

/**
 * 満振幅に対する比（0〜1）を、波形の棒の高さ（0〜1）へデシベルで目盛る。
 * Meply の voiceBarHeight と同じ規則。
 */
export function voiceBarHeight(peak: number): number {
  if (!(peak > 0)) return 0;
  const db = 20 * Math.log10(Math.min(peak, 1));
  return Math.min(1, Math.max(0, (db - VOICE_LEVEL_FLOOR_DB) / -VOICE_LEVEL_FLOOR_DB));
}

/**
 * 認識した文を書きかけへ合流させる。
 * 利用者が録音や変換の間に打った内容は上書きせず、末尾の新しい行へ足す。
 */
export function mergeVoiceDraft(current: string, inserted: string): string {
  if (current === "") return inserted;
  return current.endsWith("\n") ? current + inserted : `${current}\n${inserted}`;
}

/** 16kHz・モノラル・16bit リトルエンディアンの生PCMへ44バイトのWAVヘッダーを付ける。 */
export function pcmToWav(pcm: Uint8Array): Uint8Array {
  const wav = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(wav.buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) wav[offset + i] = text.charCodeAt(i);
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, VOICE_SAMPLE_RATE, true);
  view.setUint32(28, VOICE_SAMPLE_RATE * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  write(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  wav.set(pcm, 44);
  return wav;
}
