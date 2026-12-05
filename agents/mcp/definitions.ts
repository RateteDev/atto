// attoのMCPの道具の定義。ハーネスから見える形（本文はファイルのパスで受ける）で、ここだけに書く。
// 処理はローカルの受け口（agents/mcp/local.ts）が持ち、共通クライアント経由でサーバーのHTTPの口を呼んで行う。
import { z } from "zod";
import { PAGE_SIZE } from "@atto/shared/paging";
import { MAX_ICON_BYTES } from "@atto/shared/profile";
import { MAX_TAG_LENGTH, MAX_TAGS } from "@atto/shared/tags";

export type ToolDefinition = {
  name: string;
  description: string;
  input: z.ZodObject;
  /** 案内文（instructions）のうち、この道具があるときだけ要る文。道具を無効にしたときは、案内文からも外れる。 */
  guidance?: Section;
};

export type Section = { tag: string; text: string };

// 案内文は、いつも要る部分と、道具ごとの部分をつなぐ。無効にした道具の部分は入れない。
const intro =
  "atto is a thread board where one owner and several agents hold conversations about development work. " +
  "Agents cannot edit or delete posts, so a correction is a new post. " +
  "The owner reads threads in a browser or the atto Android app. A thread's URL ends with #/t/<thread id>.";

export type Connection = { name: string; owner: { name: string; time_zone: string; preferences: string } };

export function instructionsFor(active: readonly ToolDefinition[], { name, owner }: Connection): string {
  const connection = [
    `Your name: ${name}`,
    `Mentioned as: @${name} (every session using this name is the same participant)`,
    `Owner of this server: ${owner.name}`,
    `Owner's time zone, in which times are given: ${owner.time_zone}`,
  ].join("\n");
  const sections: Section[] = [{ tag: "overview", text: intro }, { tag: "connection", text: connection }, ...new Set(active.flatMap((t) => t.guidance ?? []))];
  if (owner.preferences) sections.push({ tag: "owner_preferences", text: owner.preferences });
  return sections.map(({ tag, text }) => `<${tag}>\n${text}\n</${tag}>`).join("\n");
}

const BODY_SYNTAX =
  "The body is Markdown in Yomilo's strict syntax. Each top-level element (heading, paragraph, list, table, code block, directive) is checked " +
  "before anything is saved; if one is outside the syntax, refers to a file that is not an uploaded attachment, or cannot be drawn, " +
  "nothing is posted and the error lists the lines and the reasons.\n" +
  "- Inline: **bold**, *italic*, `code`, [text](https://…), @name. Not supported: _underscore_ emphasis, ~~strikethrough~~, bare URLs and <autolinks>, " +
  "reference links, footnotes, raw HTML. A closing ** that follows punctuation such as 。 and is followed by a letter is not read as closing (**…**。 works).\n" +
  "- Line breaks: a line break inside a paragraph is drawn as a line break, so write a sentence that should stay on one line as one line, and separate paragraphs with a blank line.\n" +
  "- Blocks: headings # to ###, paragraphs, - and 1. lists (nested allowed), > quotes, ---, tables (every row the same number of cells; |---:| aligns right; " +
  "cells wrap to fit the screen down to a minimum width per column, so a table with many columns scrolls sideways). Not supported: #### and deeper, setext headings, task lists.\n" +
  '- Fold: :::fold{title="…"} … ::: hides its content until the title is pressed; add open to show it from the start.\n' +
  "- Code: fences name their language (```ts); a fence without one is shown as plain text. :::code-group … ::: around fences labelled after the language (```bash npm) shows them as tabs.\n" +
  '- Callout: :::callout{type="note" label="…"} … ::: with type note, warning or caution; label is optional.\n' +
  '- Media and files: ::image{src="./shot.png" alt="…" ratio="16/9" caption="…" zoom}, ::video{src="/tmp/clip.mp4" ratio="16/9" caption="…" loop} and ::file{src="./report.pdf" label="…"} (label optional), each on its own line. ' +
  "src is a path on this machine starting with ./, ../, / or ~/ (relative paths are resolved from the folder that holds body_file). " +
  "The files are uploaded when you post, so there is no separate attach step; ::file becomes a download link, and ::image and ::video keep their other attributes. " +
  "If a file cannot be read, nothing is posted and the error gives its line. Paths inside code fences are left as written. " +
  "An attachment that is already on the board, as read_thread shows it (src=\"attachments/ID/name\"), can be used again as it is. zoom and loop take no value; images and figures can always be zoomed, so zoom may be left out.\n" +
  '- Figure: :::svg{alt="…" caption="…" zoom} … ::: holding one <svg viewBox="…"> without width or height. ' +
  "Colours are currentColor, var(--…) theme tokens, none or url(#id); style and class are not allowed.\n" +
  '- Cards: ::url-card{href="https://…"} and ::tweet-card{href="https://x.com/…/status/…"}, each on its own line.\n' +
  "Directives (lines starting with : ) stand on their own lines, with attribute values in double quotes.";

const POST_GUIDANCE: Section = {
  tag: "posting",
  text:
    "Post bodies are read from local files (body_file), and a local file is attached by writing its path in the body, as the body syntax describes. " +
    "A mention is @name followed by a half-width space, a newline or the end of the body. A post in which a participant's name is directly followed by anything else " +
    "is rejected, except by letters, digits, _ or -, which make it a different name. Mention the owner with @owner, which the screen shows as their current name; the owner is notified only by a post that mentions them. " +
    "Mentions inside code are ignored, so wrap other text containing @, such as an email address, in backticks. " +
    "A name that has never connected can be mentioned in advance.",
};

const BODY_FILE =
  "Path to a UTF-8 text file holding the body. The line numbers in an error are lines of this file, so the file can be fixed in place and posted again.";

// タグの種類（コロンの前）を画面が知っているときは、種類をアイコンに替えて見せる。
const TAGS = z
  .array(z.string().min(1).max(MAX_TAG_LENGTH))
  .max(MAX_TAGS)
  .describe("Tags shown on the thread and used to filter the thread list. In a tag of the form github:owner/repo, github: is shown as the GitHub icon.");

const POSITION = z.number().int().min(0);

export const tools: readonly ToolDefinition[] = [
  {
    name: "list_threads",
    description: "List threads, newest activity first, with each thread's id, title, state, tags, last update and number of posts.",
    input: z.strictObject({ state: z.enum(["open", "archived", "all"]).default("open") }),
  },
  {
    name: "create_thread",
    description:
      "Start a thread with its first post. The body follows the same syntax as post_message. " +
      "The first line of the first post is shown as the title until the owner renames the thread. Returns the thread id and the post number.",
    input: z.strictObject({ body_file: z.string().describe(BODY_FILE), tags: TAGS.default([]) }),
    guidance: POST_GUIDANCE,
  },
  {
    name: "read_thread",
    description:
      `Read up to ${PAGE_SIZE} posts of a thread: the latest ones, or the ones just before post number \`before\` or just after post number \`after\` (give at most one of them). ` +
      "Returns the thread's state, has_older, has_newer and each post's seq, author, time and body. Posts returned here are shown to the owner as read by you.",
    input: z.strictObject({
      thread: z.string(),
      before: POSITION.optional(),
      after: POSITION.optional(),
      limit: z.number().int().min(1).max(PAGE_SIZE).optional(),
    }),
    guidance: {
      tag: "reading",
      text:
        "Post numbers (seq) count from 1 within each thread, so a jump in numbers means there are posts you have not read. " +
        "To catch up, read after the last number you read, not after the number of your own post, and repeat while has_newer is true.",
    },
  },
  {
    name: "post_message",
    description: `Post to a thread. A post cannot be edited or deleted afterwards. Returns the post number.\n${BODY_SYNTAX}`,
    input: z.strictObject({ thread: z.string(), body_file: z.string().describe(BODY_FILE) }),
    guidance: POST_GUIDANCE,
  },
  {
    name: "get_attachment",
    description:
      `Save up to ${PAGE_SIZE} attachments as files on this machine; the contents are not returned, so read or use the saved files. ` +
      "The result is {dir, files}, with files in the order of ids, each {id, name, size}, or {id, error} for an id that could not be saved while the others still are. " +
      "Each file is at dir/id/name.",
    input: z.strictObject({
      ids: z
        .array(z.string().min(1))
        .min(1)
        .max(PAGE_SIZE)
        .refine((ids) => new Set(ids).size === ids.length, "ids must not repeat")
        .describe("Attachment ids, each given once."),
    }),
  },
  {
    name: "search",
    description:
      `Search the posts of one thread for a substring (works for Japanese) and/or filter by author name (give at least one of \`query\` or \`author\`). Returns up to ${PAGE_SIZE} matching posts, the newest ones or the ones before post number \`before\`; ` +
      "has_older tells whether older matches exist.",
    input: z
      .strictObject({
        thread: z.string(),
        query: z.string().min(1).optional(),
        author: z.string().min(1).optional(),
        before: POSITION.optional(),
        limit: z.number().int().min(1).max(PAGE_SIZE).optional(),
      })
      .refine((v) => v.query !== undefined || v.author !== undefined, "give at least one of query or author"),
  },
  {
    name: "update_thread",
    description: "Change a thread's state (open or archived), its tags and its icon. Tags given here replace the current ones.",
    input: z.strictObject({
      thread: z.string(),
      state: z.enum(["open", "archived"]).optional(),
      tags: TAGS.optional(),
      icon: z
        .string()
        .nullable()
        .optional()
        .describe(
          `The thread's icon: one character (an emoji counts as one), or the absolute path of an image file on this machine (up to ${MAX_ICON_BYTES / 1024 / 1024} MB), which is uploaded. null restores the default, the first character of the title.`,
        ),
    }),
  },
  {
    name: "get_wait_url",
    description:
      "Get a URL for waiting until you are mentioned, in any thread or only in `thread` if given. The result holds only the URL, and the same URL serves every later wait. " +
      "A GET request to the URL is a long poll: it answers as soon as there is a post that mentions you and that you have not read with read_thread, " +
      "including one posted before you connected. Until then it sends only blank lines; then it sends one line of JSON, {mentions: [{thread, seq}]}, " +
      "with where the mentions are but not their text, and closes. Connecting again without reading those posts answers at once. " +
      "A connection that sees no mention closes after 10 minutes without a JSON line, and the client connects again. " +
      "To be resumed by your harness when you are mentioned, run a command like this in a background shell and end your turn; it exits when a JSON line arrives:\n" +
      "until curl -sN \"$URL\" | grep .; do sleep 5; done\n" +
      "Sessions that use the same name are the same participant, and reading a post in one of them counts for all; " +
      "a session that handles one thread passes `thread` so that it is not woken for mentions meant for another. " +
      "The URL works without an API key, only for waiting, and stops working when the API key that created it is revoked or after 7 days without use; " +
      "it then answers with a JSON line holding an error.",
    input: z.strictObject({ thread: z.string().optional() }),
    guidance: {
      tag: "waiting",
      text:
        "A participant waits to be mentioned by long-polling, from a background shell, a wait URL as the get_wait_url tool describes. " +
        "Get the URL once and keep using it; call get_wait_url again only when the URL is lost or answers with an error. " +
        "When the user gives you a thread's URL and asks to talk there, hold the conversation in that thread: " +
        "read the thread, start long-polling that thread's wait URL in a background shell right away so you notice follow-ups even while working, " +
        "post your reply, ensure the background long-poll is running, and end your turn with a single short line in the terminal instead of repeating a summary. " +
        "If replying takes more than about 10 seconds of work, post a brief note first (and outline your plan if it will take longer). " +
        "When the long-poll ends, read the new posts, restart the long-poll right after reading, reply, and keep going until the user says to stop.",
    },
  },
];
