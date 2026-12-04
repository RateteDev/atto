import { mkdtempSync } from "node:fs";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { FormattedPost } from "@atto/client";

export const DEFAULT_MAX_TOTAL_BYTES = 64 * 1024;

export type OutputPost =
  | FormattedPost
  | {
      seq: number;
      author: string;
      at: string;
      body: string;
      truncated: true;
      original_bytes: number;
    };

export type FormatPostsOptions = {
  maxPostBytes?: number;
  maxTotalBytes?: number;
  outPath?: string;
};

export function truncateUtf8(text: string, maxBytes: number): { value: string; truncated: boolean; originalBytes: number } {
  const originalBytes = Buffer.byteLength(text, "utf8");
  if (originalBytes <= maxBytes) {
    return { value: text, truncated: false, originalBytes };
  }
  let used = 0;
  let out = "";
  for (const ch of text) {
    const size = Buffer.byteLength(ch, "utf8");
    if (used + size > maxBytes) break;
    out += ch;
    used += size;
  }
  return { value: out, truncated: true, originalBytes };
}

export function applyPostLimit(posts: readonly FormattedPost[], maxPostBytes?: number): OutputPost[] {
  if (maxPostBytes === undefined) return [...posts];
  return posts.map((post) => {
    const result = truncateUtf8(post.body, maxPostBytes);
    if (!result.truncated) return post;
    return {
      seq: post.seq,
      author: post.author,
      at: post.at,
      body: result.value,
      truncated: true,
      original_bytes: result.originalBytes,
    };
  });
}

async function writeOutputFile(content: string, outPath?: string): Promise<string> {
  if (outPath !== undefined) {
    const full = resolve(outPath);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content, { encoding: "utf8", mode: 0o600 });
    return full;
  }
  const dir = mkdtempSync(join(tmpdir(), "atto-cli-"));
  await chmod(dir, 0o700);
  const file = join(dir, "output.json");
  await writeFile(file, content, { encoding: "utf8", mode: 0o600 });
  return file;
}

export async function formatPostsOutput<T extends { posts: FormattedPost[] }>(
  payload: T,
  options: FormatPostsOptions,
): Promise<unknown> {
  const posts = applyPostLimit(payload.posts, options.maxPostBytes);
  const fullPayload = { ...payload, posts };
  const serialized = JSON.stringify(fullPayload);
  const totalBytes = Buffer.byteLength(serialized, "utf8");
  const limit = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  if (options.outPath === undefined && totalBytes <= limit) {
    return fullPayload;
  }
  const savedTo = await writeOutputFile(serialized, options.outPath);
  const { posts: _ignored, ...meta } = payload;
  const seqRange =
    posts.length > 0 ? { first: posts[0]!.seq, last: posts[posts.length - 1]!.seq } : null;
  return {
    ...meta,
    saved_to: savedTo,
    total_bytes: totalBytes,
    count: posts.length,
    seq_range: seqRange,
    posts: posts.map((p) => ({
      seq: p.seq,
      author: p.author,
      at: p.at,
      bytes: "original_bytes" in p ? p.original_bytes : Buffer.byteLength(p.body, "utf8"),
      ...("truncated" in p ? { truncated: true } : {}),
    })),
  };
}
