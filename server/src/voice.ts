// 音声の文字起こし。生PCMへWAVヘッダーだけを付け、ホストの whisper.cpp サーバー（ATTO_VOICE_URL）へ渡す。
// 直前の 1 発言・書きかけ・参加者名・スレッド名を prompt として添え、追加遅延なしで固有名詞の誤認識を抑える。
import type { Database } from "bun:sqlite";
import { pcmToWav, VOICE_MAX_PCM_BYTES, VOICE_MIN_RECORD_MS, VOICE_SAMPLE_RATE } from "@atto/shared/voice";
import * as db from "./db";
import { HttpError } from "./http-error";

export type VoiceConfig = {
  url: string;
};

export type VoiceContext = {
  threadTitle: string | null;
  participants: string[];
  lastPost: { author: string; excerpt: string } | null;
  draft: string;
};

export function readVoiceConfig(): VoiceConfig | undefined {
  const raw = process.env.ATTO_VOICE_URL?.trim();
  if (!raw) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`ATTO_VOICE_URL must be a valid URL, got ${raw}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`ATTO_VOICE_URL must use http or https, got ${raw}`);
  }
  return { url: parsed.toString() };
}

const MIN_PCM_BYTES = Math.floor((VOICE_SAMPLE_RATE * 2 * VOICE_MIN_RECORD_MS) / 1000);

function cleanExcerpt(body: string, maxChars: number): string {
  const stripped = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^::[a-z-]+(?:\{[^}]*\})?$/gm, " ")
    .replace(/\s+/g, " ")
    .trim();
  return [...stripped].slice(0, maxChars).join("");
}

/** 直前の 1 発言と書きかけを中心に、Whisper の prompt 用文脈を組み立てる。 */
export function buildVoiceContext(database: Database, threadId: string | null, draft: string): VoiceContext {
  const participants = db.listParticipants(database).map((p) => p.name);
  const trimmedDraft = cleanExcerpt(draft, 200);
  if (!threadId) return { threadTitle: null, participants, lastPost: null, draft: trimmedDraft };
  const thread = db.getThread(database, threadId);
  if (!thread) return { threadTitle: null, participants, lastPost: null, draft: trimmedDraft };
  const latest = db.readPage(database, threadId, { limit: 1 }).posts[0];
  const lastPost = latest
    ? { author: latest.author_name ?? latest.author, excerpt: cleanExcerpt(latest.body, 200) }
    : null;
  return {
    threadTitle: thread.title,
    participants,
    lastPost: lastPost?.excerpt ? lastPost : null,
    draft: trimmedDraft,
  };
}

export function buildWhisperPrompt(ctx: VoiceContext): string {
  const parts: string[] = [];
  if (ctx.participants.length > 0) parts.push(`参加者: ${ctx.participants.join("、")}`);
  if (ctx.threadTitle) parts.push(`話題: ${ctx.threadTitle}`);
  if (ctx.lastPost) parts.push(`直前: ${cleanExcerpt(ctx.lastPost.excerpt, 90)}`);
  if (ctx.draft) parts.push(`入力中: ${cleanExcerpt(ctx.draft, 70)}`);
  return [...parts.join("。 ")].slice(0, 200).join("");
}

export async function transcribePcm(config: VoiceConfig, pcm: Uint8Array, context: VoiceContext): Promise<{ text: string; no_speech: boolean }> {
  if (pcm.byteLength < MIN_PCM_BYTES || pcm.byteLength % 2 !== 0) {
    return { text: "", no_speech: true };
  }
  if (pcm.byteLength > VOICE_MAX_PCM_BYTES) {
    throw new HttpError(413, "音声が長すぎます（最大60秒）");
  }
  const wav = pcmToWav(pcm);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "voice.wav");
  form.append("language", "ja");
  form.append("response_format", "json");
  const prompt = buildWhisperPrompt(context);
  if (prompt) form.append("prompt", prompt);

  const res = await fetch(config.url, { method: "POST", body: form, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new HttpError(502, `音声認識サーバーが失敗しました（${res.status}）`);
  const data = (await res.json()) as { text?: unknown };
  const text = typeof data.text === "string" ? data.text.trim() : "";
  return { text, no_speech: text.length === 0 };
}
