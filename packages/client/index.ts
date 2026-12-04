import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { attachmentPath } from "@atto/shared/attachments";
import { NAME_HEADER } from "@atto/shared/profile";
import { zonedTime } from "@atto/shared/time";
import { firstLine } from "@atto/shared/title";
import {
  attachLocalFiles,
  LOCAL_PATH_PATTERN,
  readIconFile,
  type SavedAttachment,
  saveAttachments,
} from "./attachments";
import { type TokenProvider } from "./token";

export { resolveTokenProvider, type TokenProvider } from "./token";
export {
  createDownloadDir,
  DEFAULT_DOWNLOADS_PREFIX,
  readIconFile,
  removeAbandonedDownloads,
  type SavedAttachment,
} from "./attachments";

export const DEFAULT_USER_AGENT = "atto-client/0.1";

export type OwnerProfile = { name: string; time_zone: string; preferences: string };

export type ThreadListItem = {
  id: string;
  title: string;
  state: "open" | "archived";
  tags: string[];
  updated_at: string;
  posts: number;
};

export type FormattedPost = {
  seq: number;
  author: string;
  at: string;
  body: string;
};

export type ReadThreadResult = {
  state: "open" | "archived";
  has_older: boolean;
  has_newer: boolean;
  posts: FormattedPost[];
};

export type SearchPostsResult = {
  has_older: boolean;
  posts: FormattedPost[];
};

export type UpdateThreadResult = {
  state: "open" | "archived";
  tags: string[];
  icon: string | null;
};

export class AttoApiError extends Error {
  readonly status: number;
  readonly data: Record<string, unknown>;

  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.name = "AttoApiError";
    this.status = status;
    this.data = data;
  }
}

export type ClientOptions = {
  url: string;
  name: string;
  getToken: TokenProvider;
  userAgent?: string;
};

type RawPost = { seq: number; author_name: string; created_at: number; body: string };

export function createClient(options: ClientOptions) {
  const name = options.name.trim();
  if (!name) throw new Error("ATTO_NAME must not be empty");
  let base: URL;
  try {
    base = new URL(options.url.trim());
  } catch {
    throw new Error(`ATTO_URL is not a URL: ${options.url}`);
  }
  const userAgent = options.userAgent?.trim() || DEFAULT_USER_AGENT;

  async function fetchApi(path: string, init: RequestInit = {}): Promise<Response> {
    const token = (await options.getToken()).trim();
    if (!token) throw new Error("token provider returned an empty token");
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
      Authorization: `Bearer ${token}`,
      [NAME_HEADER]: encodeURIComponent(name),
      "User-Agent": userAgent,
    };
    const res = await fetch(new URL(path, base), { ...init, headers });
    if (res.ok) return res;
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const message = typeof body.error === "string" ? body.error : `HTTP ${res.status}`;
    throw new AttoApiError(res.status, message, body);
  }

  const api = async (path: string, init?: RequestInit): Promise<any> => (await fetchApi(path, init)).json();
  const send = (path: string, method: string, body: unknown): Promise<any> =>
    api(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const threadPath = (thread: string) => `/api/threads/${encodeURIComponent(thread)}`;

  const uploadAttachment = async (fileName: string, mime: string, bytes: Buffer): Promise<{ id: string; name: string }> => {
    const info = await api(`/api/attachments?name=${encodeURIComponent(fileName)}`, {
      method: "POST",
      headers: { "Content-Type": mime },
      body: bytes,
    });
    return { id: info.id, name: info.name };
  };

  async function readOwner(): Promise<OwnerProfile> {
    const owner = (await api("/api/owner")) as OwnerProfile;
    if (typeof owner.preferences !== "string") {
      throw new Error(`${base.origin} does not return the owner's preferences; update the atto server`);
    }
    return owner;
  }

  async function formatPosts(posts: readonly RawPost[]): Promise<FormattedPost[]> {
    const { time_zone } = await readOwner();
    return posts.map((p) => ({
      seq: p.seq,
      author: p.author_name,
      at: zonedTime(p.created_at, time_zone),
      body: p.body,
    }));
  }

  async function resolveBody(input: { body?: string; bodyFile?: string; baseDir?: string }): Promise<string> {
    if (input.body !== undefined && input.bodyFile !== undefined) {
      throw new Error("give either body or bodyFile, not both");
    }
    if (input.bodyFile !== undefined) {
      const fullPath = resolve(input.bodyFile);
      const raw = await readFile(fullPath, "utf8");
      return attachLocalFiles(raw, dirname(fullPath), uploadAttachment);
    }
    if (input.body !== undefined) {
      return attachLocalFiles(input.body, input.baseDir ?? process.cwd(), uploadAttachment);
    }
    throw new Error("body or bodyFile is required");
  }

  async function uploadThreadIcon(path: string): Promise<string> {
    if (path.startsWith(".")) {
      throw new Error(`Not changed: give the image as an absolute path, not ${path}`);
    }
    const { name: fileName, mime, bytes } = await readIconFile(path, "Not changed");
    const info = await uploadAttachment(fileName, mime, bytes);
    return attachmentPath(info.id, info.name);
  }

  return {
    base,
    name,
    userAgent,
    readOwner,
    async setIcon(iconPath: string): Promise<{ changed: boolean }> {
      const { mime, bytes } = await readIconFile(iconPath, "ATTO_ICON");
      return api("/api/me/icon", { method: "PUT", headers: { "Content-Type": mime }, body: bytes });
    },
    async listThreads(state: "open" | "archived" | "all" = "open"): Promise<ThreadListItem[]> {
      const [threads, { time_zone }] = await Promise.all([api(`/api/threads?state=${encodeURIComponent(state)}`), readOwner()]);
      return (threads as any[]).map((t) => ({
        id: t.id,
        title: t.title ?? firstLine(t.first_body),
        state: t.state,
        tags: t.tags,
        updated_at: zonedTime(t.updated_at, time_zone),
        posts: t.post_count,
      }));
    },
    async createThread(input: { body?: string; bodyFile?: string; baseDir?: string; tags?: string[] }): Promise<{ thread: string; seq: number }> {
      const body = await resolveBody(input);
      const r = await send("/api/threads", "POST", { body, tags: input.tags ?? [] });
      return { thread: r.thread.id, seq: r.post.seq };
    },
    async readThread(input: { thread: string; before?: number; after?: number; limit?: number }): Promise<ReadThreadResult> {
      const r = await send(`${threadPath(input.thread)}/reads`, "POST", {
        before: input.before,
        after: input.after,
        limit: input.limit,
      });
      return {
        state: r.thread.state,
        has_older: r.has_older,
        has_newer: r.has_newer,
        posts: await formatPosts(r.posts),
      };
    },
    async postMessage(input: { thread: string; body?: string; bodyFile?: string; baseDir?: string; noSelfPostAfter?: number }): Promise<{ seq: number }> {
      const body = await resolveBody(input);
      const payload: Record<string, unknown> = { body };
      if (input.noSelfPostAfter !== undefined) payload.no_self_post_after = input.noSelfPostAfter;
      const r = await send(`${threadPath(input.thread)}/posts`, "POST", payload);
      return { seq: r.seq };
    },
    async search(input: { thread: string; query?: string; author?: string; before?: number; limit?: number }): Promise<SearchPostsResult> {
      const params = new URLSearchParams({ thread: input.thread });
      if (input.query !== undefined) params.set("q", input.query);
      if (input.author !== undefined) params.set("author", input.author);
      if (input.before !== undefined) params.set("before", String(input.before));
      if (input.limit !== undefined) params.set("limit", String(input.limit));
      const r = await api(`/api/search/posts?${params}`);
      return { has_older: r.has_older, posts: await formatPosts(r.posts) };
    },
    async updateThread(input: { thread: string; state?: "open" | "archived"; tags?: string[]; icon?: string | null }): Promise<UpdateThreadResult> {
      const icon = typeof input.icon === "string" && LOCAL_PATH_PATTERN.test(input.icon) ? await uploadThreadIcon(input.icon) : input.icon;
      const r = await send(threadPath(input.thread), "PATCH", {
        state: input.state,
        tags: input.tags,
        icon,
      });
      return { state: r.state, tags: r.tags, icon: r.icon };
    },
    async getWaitUrl(thread?: string): Promise<{ url: string }> {
      return send("/api/waits", "POST", thread === undefined ? {} : { thread });
    },
    async downloadAttachments(ids: readonly string[], dir: string): Promise<{ dir: string; files: SavedAttachment[] }> {
      const files = await saveAttachments(
        ids,
        dir,
        (id) => api(`/api/attachments/${encodeURIComponent(id)}/info`),
        (id) => fetchApi(`/api/attachments/${encodeURIComponent(id)}`),
      );
      return { dir, files };
    },
  };
}

export type AttoClient = ReturnType<typeof createClient>;
