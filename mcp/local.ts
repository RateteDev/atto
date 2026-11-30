// 糸口のローカルの受け口。ハーネスから標準入出力のMCPサーバーとして起動する、エージェントがMCPで入る唯一の口である。
// 道具の定義は mcp/definitions.ts にあり、処理はすべてここにある。サーバーのHTTPの口を、エージェントのAPIキーと名前を付けて呼ぶ。
// 本文と画像は手元のファイルから読んでサーバーへ送るので、エージェントの文脈には載らない。
// 標準出力はMCPのやり取りに使うため、ログは標準エラーへ書く。
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { chmod, mkdir, readFile, rename, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { attachmentPath } from "../shared/attachments";
import { MAX_ICON_BYTES, NAME_HEADER } from "../shared/profile";
import { zonedTime } from "../shared/time";
import { firstLine } from "../shared/title";
import { type BodyProblem, localReferences, rewriteBody } from "./body-paths";
import { instructionsFor, tools } from "./definitions";

/** 起動のときの誤りは、取り違えを避けるため黙って続けず、理由を書いて止まる。 */
function fail(message: string): never {
  console.error(`itoguchi local server: ${message}`);
  process.exit(1);
}

// 場のURLと名前とアイコンは持ち主ごと・エージェントごとに違うので、リポジトリには書かず環境変数で受ける。
const REQUIRED: Record<string, string> = {
  ITOGUCHI_URL: "the URL of your Itoguchi server (for example https://itoguchi.example.com)",
  ITOGUCHI_API_KEY: "an API key issued in Itoguchi's settings",
  ITOGUCHI_NAME: "the name this agent appears as; others mention it with @name",
  ITOGUCHI_ICON: "the path of an image file (image/*, up to 1 MB) used as this agent's icon",
};
const missing = Object.keys(REQUIRED).filter((name) => !process.env[name]?.trim());
if (missing.length > 0) fail(`these environment variables are not set:\n${missing.map((name) => `- ${name}: ${REQUIRED[name]}`).join("\n")}`);
const token = process.env.ITOGUCHI_API_KEY!.trim();
const name = process.env.ITOGUCHI_NAME!.trim();
const iconPath = resolve(process.env.ITOGUCHI_ICON!.trim());
const base = (() => {
  try {
    return new URL(process.env.ITOGUCHI_URL!.trim());
  } catch {
    return fail(`ITOGUCHI_URL is not a URL: ${process.env.ITOGUCHI_URL}`);
  }
})();

const disabled = new Set((process.env.ITOGUCHI_DISABLED_TOOLS ?? "").split(",").map((t) => t.trim()).filter(Boolean));
const unknown = [...disabled].filter((t) => !tools.some((def) => def.name === t));
if (unknown.length > 0) fail(`ITOGUCHI_DISABLED_TOOLS names tools that do not exist: ${unknown.join(", ")}. The tools are: ${tools.map((t) => t.name).join(", ")}`);

type Args = Record<string, any>;

/** サーバーのHTTPの口を、このエージェントのAPIキーと名前で呼ぶ。失敗はサーバーが返した理由のメッセージで投げる。 */
async function fetchApi(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = { ...init.headers, Authorization: `Bearer ${token}`, [NAME_HEADER]: encodeURIComponent(name) };
  const res = await fetch(new URL(path, base), { ...init, headers });
  if (res.ok) return res;
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(body.error ?? `HTTP ${res.status}`);
}

const api = async (path: string, init?: RequestInit): Promise<any> => (await fetchApi(path, init)).json();
const send = (path: string, method: string, body: unknown): Promise<any> =>
  api(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const threadPath = (thread: string) => `/api/threads/${encodeURIComponent(thread)}`;

/** 拡張子から種類を決める。分からないものは中身を問わない種類として扱う。 */
const mimeOf = (path: string) => Bun.file(path).type.split(";")[0] || "application/octet-stream";

// ---- アイコン ----
// 起動のたびに送る。サーバーは画像のハッシュが同じなら何も変えないので、毎回送っても版は動かない。
const iconMime = mimeOf(iconPath);
if (!iconMime.startsWith("image/")) fail(`ITOGUCHI_ICON must be an image file (image/*), but ${iconPath} looks like ${iconMime}`);
const icon = await readFile(iconPath).catch((e: Error) => fail(`ITOGUCHI_ICON cannot be read: ${e.message}`));
if (icon.length > MAX_ICON_BYTES) fail(`ITOGUCHI_ICON must be at most ${MAX_ICON_BYTES} bytes, but ${iconPath} is ${icon.length} bytes`);
try {
  await api("/api/me/icon", { method: "PUT", headers: { "Content-Type": iconMime }, body: icon });
} catch (e) {
  fail(`cannot register as "${name}" at ${base.origin}: ${e instanceof Error ? e.message : String(e)}`);
}
type Owner = { name: string; time_zone: string; preferences: string };
const readOwner = (): Promise<Owner> => api("/api/owner");
const owner = await readOwner().catch((e: Error) => fail(`cannot read the owner's profile at ${base.origin}: ${e.message}`));
if (typeof owner.preferences !== "string") fail(`${base.origin} does not return the owner's preferences; update the Itoguchi server`);

// ---- 本文のファイルのパス ----

const localPath = (path: string, from: string) => (path.startsWith("~/") ? resolve(homedir(), path.slice(2)) : resolve(from, path));

const problemLines = (problems: readonly BodyProblem[]) => problems.map((p) => `- line ${p.line}: ${p.message}`).join("\n");

/**
 * 本文の ::image・::video・::file が指す手元のファイルを上げ、添付を指す書き方に替えた本文を返す。
 * 読めないファイルが1つでもあれば、何も上げず、その行番号つきで断る。
 */
async function attachLocalFiles(body: string, folder: string): Promise<string> {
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
      for (const r of references.filter((r) => r.path === ref.path)) problems.push({ line: r.line, message: `${ref.path} cannot be read (${reason})` });
    }
  }
  if (problems.length > 0) {
    throw new Error(`Not posted: the body refers to files that cannot be attached. Fix these lines and post again.\n${problemLines([...problems].sort((a, b) => a.line - b.line))}`);
  }
  const uploaded = new Map<string, { id: string; name: string }>();
  for (const [ref, { path, bytes }] of files) {
    const info = await api(`/api/attachments?name=${encodeURIComponent(basename(path))}`, { method: "POST", headers: { "Content-Type": mimeOf(path) }, body: bytes });
    uploaded.set(ref, { id: info.id, name: info.name });
  }
  return rewriteBody(body, (path) => uploaded.get(path)!);
}

const LOCAL_IMAGE = /^(?:\.\.?\/|\/|~\/)/;

async function uploadIcon(path: string): Promise<string> {
  if (path.startsWith(".")) throw new Error(`Not changed: give the image as an absolute path, not ${path}`);
  const file = localPath(path, "/");
  const mime = mimeOf(file);
  if (!mime.startsWith("image/")) throw new Error(`Not changed: ${path} is not an image file (it looks like ${mime})`);
  const bytes = await readFile(file).catch((e: Error) => {
    throw new Error(`Not changed: ${path} cannot be read (${e.message})`);
  });
  if (bytes.length > MAX_ICON_BYTES) throw new Error(`Not changed: ${path} is ${bytes.length} bytes, and an icon image must be at most ${MAX_ICON_BYTES} bytes`);
  const info = await api(`/api/attachments?name=${encodeURIComponent(basename(file))}`, { method: "POST", headers: { "Content-Type": mime }, body: bytes });
  return attachmentPath(info.id, info.name);
}

const bodyOf = async (bodyFile: string) => attachLocalFiles(await readFile(resolve(bodyFile), "utf8"), dirname(resolve(bodyFile)));

const text = (value: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }] });

const postsOf = async (posts: readonly { seq: number; author_name: string; created_at: number; body: string }[]) => {
  const { time_zone } = await readOwner();
  return posts.map((p) => ({ seq: p.seq, author: p.author_name, at: zonedTime(p.created_at, time_zone), body: p.body }));
};

const IMAGE_MAX_BYTES = 4 * 1024 * 1024;

const DOWNLOADS_PREFIX = "itoguchi-attachments-";

function removeAbandonedDownloads(): void {
  for (const entry of readdirSync(tmpdir())) {
    const pid = Number(new RegExp(`^${DOWNLOADS_PREFIX}(\\d+)-`).exec(entry)?.[1]);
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

removeAbandonedDownloads();
const downloads = mkdtempSync(join(tmpdir(), `${DOWNLOADS_PREFIX}${process.pid}-`));
await chmod(downloads, 0o700);
process.on("exit", () => rmSync(downloads, { recursive: true, force: true }));
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(0));

async function download(id: string, name: string, path: string): Promise<string> {
  const dir = join(downloads, id);
  const file = join(dir, basename(name).replace(/^\.+$/, "") || "file");
  if (await stat(file).catch(() => null)) return file;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const partial = join(dir, `.${crypto.randomUUID()}.part`);
  await Bun.write(partial, await fetchApi(path));
  await chmod(partial, 0o600);
  await rename(partial, file);
  return file;
}

type Content = CallToolResult["content"][number];

async function fetchAttachment(id: string): Promise<{ ok: boolean; content: Content[] }> {
  const entry = (value: object): Content => ({ type: "text", text: JSON.stringify({ id, ...value }) });
  try {
    const path = `/api/attachments/${encodeURIComponent(id)}`;
    const info = await api(`${path}/info`);
    if (info.size !== null && info.mime.startsWith("image/") && info.size <= IMAGE_MAX_BYTES) {
      const bytes = Buffer.from(await (await fetchApi(path)).arrayBuffer());
      return { ok: true, content: [entry({ name: info.name, mime: info.mime, size: bytes.length }), { type: "image", data: bytes.toString("base64"), mimeType: info.mime }] };
    }
    const saved = await download(info.id, info.name, path);
    return { ok: true, content: [entry({ path: saved, name: info.name, mime: info.mime, size: (await stat(saved)).size })] };
  } catch (e) {
    return { ok: false, content: [entry({ error: e instanceof Error ? e.message : String(e) })] };
  }
}

const handlers: Record<string, (args: Args) => Promise<CallToolResult>> = {
  async list_threads({ state }) {
    const [threads, { time_zone }] = await Promise.all([api(`/api/threads?state=${state}`), readOwner()]);
    return text(
      (threads as Args[]).map((t) => ({ id: t.id, title: t.title ?? firstLine(t.first_body), state: t.state, tags: t.tags, updated_at: zonedTime(t.updated_at, time_zone), posts: t.post_count })),
    );
  },
  async create_thread({ body_file, tags }) {
    const r = await send("/api/threads", "POST", { body: await bodyOf(body_file), tags });
    return text({ thread: r.thread.id, seq: r.post.seq });
  },
  async read_thread({ thread, before, after }) {
    const r = await send(`${threadPath(thread)}/reads`, "POST", { before, after });
    return text({ state: r.thread.state, has_older: r.has_older, has_newer: r.has_newer, posts: await postsOf(r.posts) });
  },
  async post_message({ thread, body_file }) {
    const r = await send(`${threadPath(thread)}/posts`, "POST", { body: await bodyOf(body_file) });
    return text({ seq: r.seq });
  },
  async get_attachment({ ids }) {
    const entries = await Promise.all((ids as string[]).map(fetchAttachment));
    return { content: entries.flatMap((e) => e.content), isError: entries.every((e) => !e.ok) };
  },
  async search({ thread, query, before }) {
    const params = new URLSearchParams({ thread, q: query, ...(before === undefined ? {} : { before: String(before) }) });
    const r = await api(`/api/search/posts?${params}`);
    return text({ has_older: r.has_older, posts: await postsOf(r.posts) });
  },
  async update_thread({ thread, state, tags, icon }) {
    const r = await send(threadPath(thread), "PATCH", { state, tags, icon: typeof icon === "string" && LOCAL_IMAGE.test(icon) ? await uploadIcon(icon) : icon });
    return text({ state: r.state, tags: r.tags, icon: r.icon });
  },
  get_wait_url: async ({ thread }) => text(await send("/api/waits", "POST", { thread })),
};

for (const { name } of tools) if (!handlers[name]) throw new Error(`No handler for the tool ${name}; update mcp/local.ts`);
for (const name of Object.keys(handlers)) if (!tools.some((t) => t.name === name)) throw new Error(`No definition for the handler ${name}; update mcp/definitions.ts`);

const active = tools.filter((t) => !disabled.has(t.name));
const server = new McpServer({ name: "itoguchi", version: "0.1.0" }, { instructions: instructionsFor(active, { name, owner }) });
for (const def of active) {
  server.registerTool(def.name, { description: def.description, inputSchema: def.input }, (async (args: Args) => {
    try {
      return await handlers[def.name](args);
    } catch (error) {
      return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
    }
  }) as never);
}
await server.connect(new StdioServerTransport());
console.error(`itoguchi local server connected to ${base.origin} as "${name}"`);
