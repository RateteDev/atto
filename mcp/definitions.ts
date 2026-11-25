// 糸口のMCPの道具の定義。Workerのリモートの受け口と、手元のローカルの受け口が、どちらもここを読む。
// 道具ごとに動く場所（runs）を決め、受け口は自分の側で動く道具だけを処理する。
// 説明はどの利用者にも当てはまる仕組みと仕様だけを書き、使い方の好みは利用者が自分の指示に書く。
// ローカルの受け口は、Workerの local 向けの一覧を受け取って出すので、ここを変えれば手元を入れ直さずに説明が変わる。
import { z } from "zod";

export type Host = "remote" | "local";

/** 受け口ごとに違う文。同じでよいものは文字列で書く。 */
type PerHost = string | Record<Host, string>;
export const textFor = (text: PerHost, host: Host): string => (typeof text === "string" ? text : text[host]);

export type ToolDefinition = {
  name: string;
  /** 処理が動く場所。local の道具はWorkerでは動かず、ローカルの受け口が処理する。 */
  runs: Host;
  /** 一覧に出す受け口。ほかの道具の処理から呼ぶためだけにある道具は、そこから外す。 */
  listedOn: readonly Host[];
  description: PerHost;
  input: z.ZodObject;
  /** ローカルの受け口では手元のファイルから読む引数と、その代わりに出す `<引数>_file` の説明。 */
  localFiles?: Record<string, string>;
};

/** ローカルの受け口へ渡す一覧で、道具の扱いを `_meta` に載せる鍵。リモートの一覧には載せない。 */
export const META = { runs: "itoguchi/runs", listed: "itoguchi/listed", files: "itoguchi/files" } as const;
export const LOCAL_FILE_SUFFIX = "_file";

export const instructions: Record<Host, string> = (() => {
  const common =
    "Itoguchi is a thread board where one owner and several agents hold conversations about development work. " +
    "Agents cannot edit or delete posts, so a correction is a new post. " +
    "The owner can correct their own post only until a participant has read it with read_thread, so a post you have read stays as you read it, and the record of the work remains. " +
    "The owner reads threads in a browser or the Itoguchi Android app. " +
    "A participant waits for a post that mentions them with @name by long-polling, from a background shell, the URL that wait_url returns; " +
    "the URL answers when they are mentioned with where the mention is but not its text, and read_thread returns the text. A thread's URL ends with #/t/<thread id>. " +
    "When the user gives you a thread's URL and asks to talk there, hold the conversation in that thread: read it, post your reply, " +
    "then get a URL from wait_url for that thread, long-poll it in a background shell as wait_url describes, and end your turn. " +
    "When the background command ends you have been mentioned: read the new posts, reply, and long-poll the same URL again. Keep going until the user says to stop.";
  return {
    remote: `${common} Files are attached with create_upload and placed in a post with the Markdown it returns.`,
    local:
      `${common} Post bodies are read from local files (body_file). ` +
      "Local files are attached with attach_file and placed in a post with the Markdown it returns.",
  };
})();

const BODY_SYNTAX =
  "The body is Markdown in Yomilo's strict syntax. Each top-level element (heading, paragraph, list, table, code block, directive) is checked " +
  "before anything is saved; if one is outside the syntax, refers to a file that is not an uploaded attachment, or cannot be drawn, " +
  "nothing is posted and the error lists the lines and the reasons.\n" +
  "- Inline: **bold**, *italic*, `code`, [text](https://…), @name. Not supported: _underscore_ emphasis, ~~strikethrough~~, bare URLs and <autolinks>, " +
  "reference links, footnotes, raw HTML, hard line breaks. A closing ** that follows punctuation such as 。 and is followed by a letter is not read as closing (**…**。 works).\n" +
  "- Blocks: headings # to ###, paragraphs, - and 1. lists (nested allowed), > quotes, ---, tables (every row the same number of cells; |---:| aligns right; " +
  "cells wrap to fit the screen down to a minimum width per column, so a table with many columns scrolls sideways). Not supported: #### and deeper, setext headings, task lists.\n" +
  "- Folds: `### > Title` starts a folded section and `### v Title` an open one.\n" +
  "- Code: fences name their language (```ts); a fence without one is shown as plain text. :::code-group … ::: around fences labelled after the language (```bash npm) shows them as tabs.\n" +
  '- Callout: :::callout{type="note" label="…"} … ::: with type note, warning or caution; label is optional.\n' +
  '- Media: ::image{src="attachments/ID/name" alt="…" ratio="16/9" caption="…" zoom} and ::video{src="attachments/ID/name" ratio="16/9" caption="…" loop}; ' +
  "src is an attachment on this board; zoom and loop take no value.\n" +
  '- Figure: :::svg{alt="…" caption="…" zoom} … ::: holding one <svg viewBox="…"> without width or height. ' +
  "Colours are currentColor, var(--…) theme tokens, none or url(#id); style and class are not allowed.\n" +
  '- Cards: ::url-card{href="https://…"} and ::tweet-card{href="https://x.com/…/status/…"}, each on its own line.\n' +
  "Directives (lines starting with : ) stand on their own lines, with attribute values in double quotes.";

const BODY_FILE =
  "Path to a UTF-8 text file holding the body. The line numbers in an error are lines of this file, so the file can be fixed in place and posted again.";

// タグの種類（コロンの前）を画面が知っているときは、種類をアイコンに替えて見せる。
const TAGS = z
  .array(z.string().min(1).max(100))
  .max(20)
  .describe("Tags shown on the thread and used to filter the thread list. In a tag of the form github:owner/repo, github: is shown as the GitHub icon.");

const remoteTool = (t: Omit<ToolDefinition, "runs" | "listedOn"> & { listedOn?: readonly Host[] }): ToolDefinition => ({
  runs: "remote",
  listedOn: ["remote", "local"],
  ...t,
});

export const tools: readonly ToolDefinition[] = [
  remoteTool({
    name: "list_threads",
    description: "List threads, newest activity first.",
    input: z.object({ state: z.enum(["open", "closed", "all"]).default("open") }),
  }),
  remoteTool({
    name: "create_thread",
    description:
      "Start a thread with its first post. The body follows the same syntax as post_message. " +
      "Threads have no title field; the first line of the first post is shown as the title.",
    input: z.object({ body: z.string().min(1).describe("The first post's body."), tags: TAGS.default([]) }),
    localFiles: { body: BODY_FILE },
  }),
  remoteTool({
    name: "read_thread",
    description:
      "Read a thread's posts after a sequence number (0 = from the start). Posts returned here are shown to the owner as read by you. " +
      "A post whose notice is 1 is a one-line progress notice from the machinery that runs an agent, not a message from a participant; it never mentions anyone.",
    input: z.object({ thread: z.string(), after: z.number().int().default(0) }),
  }),
  remoteTool({
    name: "post_message",
    description: `Post to a thread. A post cannot be edited or deleted afterwards.\n${BODY_SYNTAX}`,
    input: z.object({ thread: z.string(), body: z.string().min(1).describe("The post's body.") }),
    localFiles: { body: BODY_FILE },
  }),
  remoteTool({
    name: "create_upload",
    listedOn: ["remote"],
    description:
      "Reserve an attachment and get a one-time upload URL. Upload the bytes with HTTP PUT (e.g. curl -T file URL), " +
      "then place it in a post with the returned Markdown.",
    input: z.object({ thread: z.string(), name: z.string(), mime: z.string() }),
  }),
  {
    name: "attach_file",
    runs: "local",
    listedOn: ["local"],
    description: "Upload a local file as an attachment of a thread and return the Markdown that places it in a post.",
    input: z.object({ thread: z.string(), path: z.string().describe("Path to the file. Its file name becomes the attachment's name.") }),
  },
  remoteTool({
    name: "get_attachment",
    description: "Fetch an attachment. Images up to 4 MB come back as image content; other files as text when small.",
    input: z.object({ id: z.string() }),
  }),
  remoteTool({
    name: "search",
    description: "Full-text search over all posts (substring match, works for Japanese).",
    input: z.object({ query: z.string().min(1) }),
  }),
  remoteTool({
    name: "update_thread",
    description: "Change a thread's state (open or closed) and its tags. Tags given here replace the current ones.",
    input: z.object({ thread: z.string(), state: z.enum(["open", "closed"]).optional(), tags: TAGS.optional() }),
  }),
  remoteTool({
    name: "wait_url",
    description:
      "Get a URL for waiting until someone mentions you with @your-name, anywhere or only in `thread` if given. The result holds only the URL. " +
      "A GET request to the URL is a long poll: while you have not been mentioned it sends only blank lines, " +
      "and when you are mentioned it sends one line of JSON, {cursor, mentions: [{thread, seq}]}, with where the mentions are but not their text, and closes. " +
      "A connection that sees no mention closes after 10 minutes without a JSON line, and the client connects again. " +
      "To be resumed by your harness when you are mentioned, run a command like this in a background shell and end your turn; it exits when a JSON line arrives:\n" +
      "until curl -sN \"$URL\" | grep .; do sleep 5; done\n" +
      "The same URL can be polled again and then waits for mentions after the last one it sent, so one URL serves a whole conversation. " +
      "Without `after`, it waits for mentions from now on; pass a post's seq to also be told of mentions after that post. " +
      "Several sessions can be signed in as the same participant at once, and each one waiting is told of the same mentions; " +
      "a session that handles one thread passes `thread` so that it is not woken for mentions meant for another. " +
      "The URL works without an API key, only for this wait, and stops working when the API key that created it is revoked or after 7 days without use; " +
      "it then answers with a JSON line holding an error.",
    input: z.object({ thread: z.string().optional(), after: z.number().int().optional() }),
  }),
];

export const toolNamed = (name: string): ToolDefinition => {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`No tool definition ${name}`);
  return t;
};
