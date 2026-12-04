import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { chmod, mkdir, readFile, rename, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { MAX_ICON_BYTES } from "@atto/shared/profile";
import { type BodyProblem, localReferences, rewriteBody } from "./body-paths";

export type UploadResult = { id: string; name: string };
export type UploadFn = (name: string, mime: string, bytes: Buffer) => Promise<UploadResult>;
export type SavedAttachment = { id: string; name: string; size: number } | { id: string; error: string };

export const LOCAL_PATH_PATTERN = /^(?:\.\.?\/|\/|~\/)/;
export const DEFAULT_DOWNLOADS_PREFIX = "atto-attachments-";
const DOWNLOAD_CONCURRENCY = 4;

export const mimeOf = (path: string): string => Bun.file(path).type.split(";")[0] || "application/octet-stream";

export const localPath = (path: string, from: string): string =>
  path.startsWith("~/") ? resolve(homedir(), path.slice(2)) : resolve(from, path);

const problemLines = (problems: readonly BodyProblem[]) => problems.map((p) => `- line ${p.line}: ${p.message}`).join("\n");

export async function attachLocalFiles(body: string, folder: string, upload: UploadFn): Promise<string> {
  const { references, problems } = localReferences(body);
  const files = new Map<string, { path: string; bytes: Buffer }>();
  const unreadable = new Set<string>();
  for (const ref of references) {
    if (files.has(ref.path) || unreadable.has(ref.path)) continue;
    const path = localPath(ref.path, folder);
    try {
      if (!(await stat(path)).isFile()) throw new Error("not a file");
      files.set(ref.path, { path, bytes: await readFile(path) });
    } catch (e) {
      unreadable.add(ref.path);
      const reason = e instanceof Error ? e.message : String(e);
      for (const r of references.filter((r) => r.path === ref.path)) {
        problems.push({ line: r.line, message: `${ref.path} cannot be read (${reason})` });
      }
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `Not posted: the body refers to files that cannot be attached. Fix these lines and post again.\n${problemLines([...problems].sort((a, b) => a.line - b.line))}`,
    );
  }
  const uploaded = new Map<string, UploadResult>();
  for (const [ref, { path, bytes }] of files) {
    uploaded.set(ref, await upload(basename(path), mimeOf(path), bytes));
  }
  return rewriteBody(body, (path) => uploaded.get(path)!);
}

export async function readIconFile(path: string, label: string): Promise<{ name: string; mime: string; bytes: Buffer }> {
  const resolved = localPath(path, process.cwd());
  const mime = mimeOf(resolved);
  if (!mime.startsWith("image/")) {
    throw new Error(`${label}: ${path} is not an image file (it looks like ${mime})`);
  }
  const bytes = await readFile(resolved).catch((e: Error) => {
    throw new Error(`${label}: ${path} cannot be read (${e.message})`);
  });
  if (bytes.length > MAX_ICON_BYTES) {
    throw new Error(`${label}: ${path} is ${bytes.length} bytes, and an icon image must be at most ${MAX_ICON_BYTES} bytes`);
  }
  return { name: basename(resolved), mime, bytes };
}

export function removeAbandonedDownloads(prefix = DEFAULT_DOWNLOADS_PREFIX): void {
  for (const entry of readdirSync(tmpdir())) {
    const pid = Number(new RegExp(`^${prefix}(\\d+)-`).exec(entry)?.[1]);
    if (!pid) continue;
    const dir = join(tmpdir(), entry);
    try {
      if (statSync(dir).uid !== process.getuid?.()) continue;
      process.kill(pid, 0);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ESRCH") rmSync(dir, { recursive: true, force: true });
    }
  }
}

export async function createDownloadDir(prefix = DEFAULT_DOWNLOADS_PREFIX): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), `${prefix}${process.pid}-`));
  await chmod(dir, 0o700);
  return dir;
}

async function mapLimited<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export async function saveAttachments(
  ids: readonly string[],
  downloadsDir: string,
  fetchInfo: (id: string) => Promise<{ name: string }>,
  fetchContent: (id: string) => Promise<Response>,
): Promise<SavedAttachment[]> {
  return mapLimited(ids, DOWNLOAD_CONCURRENCY, async (id): Promise<SavedAttachment> => {
    try {
      const info = await fetchInfo(id);
      const name = basename(info.name).replace(/^\.+$/, "") || "file";
      const dir = join(downloadsDir, id);
      const file = join(dir, name);
      if (!(await stat(file).catch(() => null))) {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        const partial = join(dir, `.${crypto.randomUUID()}.part`);
        await Bun.write(partial, await fetchContent(id));
        await chmod(partial, 0o600);
        await rename(partial, file);
      }
      return { id, name, size: (await stat(file)).size };
    } catch (e) {
      return { id, error: e instanceof Error ? e.message : String(e) };
    }
  });
}
