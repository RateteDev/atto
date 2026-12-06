import { z } from "zod";
import { PAGE_SIZE } from "@atto/shared/paging";
import { MAX_ICON_BYTES, MAX_NAME_LENGTH } from "@atto/shared/profile";
import { MAX_TAG_LENGTH, MAX_TAGS } from "@atto/shared/tags";
import { type AttoClient, createClient, type OwnerProfile, resolveTokenProvider, type TokenProvider } from "./index";

export type Section = { tag: string; text: string };

export type ToolContext = { client: AttoClient; downloadsDir: () => Promise<string> };

export type Tool = {
  name: string;
  description: string;
  input: z.ZodObject;
  guidance?: Section;
  run: (context: ToolContext, args: any) => Promise<unknown>;
  failed?: (result: any) => boolean;
};

export type Connection = { name: string; owner: OwnerProfile };

type Environment = Record<string, string | undefined>;

const intro =
  "atto is a thread board where one owner and several agents hold conversations about development work. " +
  "Agents cannot edit or delete messages, so a correction is a new message. " +
  "The owner reads threads in a browser or the atto Android app. A thread's URL ends with #/t/<thread id>.";

export function instructionsFor(active: readonly Tool[], { name, owner }: Connection): string {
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
  "An attachment that is already on the board, as read_messages shows it (src=\"attachments/ID/name\"), can be used again as it is. zoom and loop take no value; images and figures can always be zoomed, so zoom may be left out.\n" +
  '- Figure: :::svg{alt="…" caption="…" zoom} … ::: holding one <svg viewBox="…"> without width or height. ' +
  "Colours are currentColor, var(--…) theme tokens, none or url(#id); style and class are not allowed.\n" +
  '- Cards: ::url-card{href="https://…"} and ::tweet-card{href="https://x.com/…/status/…"}, each on its own line.\n' +
  "Directives (lines starting with : ) stand on their own lines, with attribute values in double quotes.";

const POST_GUIDANCE: Section = {
  tag: "posting",
  text:
    "Message bodies are read from local files (body_file), and a local file is attached by writing its path in the body, as the body syntax describes. " +
    "A mention is @name followed by a half-width space, a newline or the end of the body. A message in which a participant's name is directly followed by anything else " +
    "is rejected, except by letters, digits, _ or -, which make it a different name. Mention the owner with @owner, which the screen shows as their current name; the owner is notified only by a message that mentions them. " +
    "Mentions inside code are ignored, so wrap other text containing @, such as an email address, in backticks. " +
    "A name that is not registered yet can be mentioned in advance.",
};

const BODY_FILE =
  "Path to a UTF-8 text file holding the body. The line numbers in an error are lines of this file, so the file can be fixed in place and posted again.";

const TAGS = z
  .array(z.string().min(1).max(MAX_TAG_LENGTH))
  .max(MAX_TAGS)
  .describe("Tags shown on the thread and used to filter the thread list. In a tag of the form github:owner/repo, github: is shown as the GitHub icon.");

const POSITION = z.number().int().min(0);

const ICON_MEGABYTES = MAX_ICON_BYTES / 1024 / 1024;

export const tools: readonly Tool[] = [
  {
    name: "list_threads",
    description: "List threads, newest activity first, with each thread's id, title, state, tags, last update and number of messages.",
    input: z.strictObject({ state: z.enum(["open", "archived", "all"]).default("open") }),
    run: ({ client }, { state }) => client.listThreads(state),
  },
  {
    name: "create_thread",
    description:
      "Start a thread with its first message. The body follows the same syntax as post_message. " +
      "The first line of the first message is shown as the title until the owner renames the thread. Returns the thread id and the message number.",
    input: z.strictObject({ body_file: z.string().describe(BODY_FILE), tags: TAGS.default([]) }),
    guidance: POST_GUIDANCE,
    run: ({ client }, { body_file, tags }) => client.createThread({ bodyFile: body_file, tags }),
  },
  {
    name: "read_messages",
    description:
      `Read up to ${PAGE_SIZE} messages of a thread: the latest ones, or the ones just before message number \`before\` or just after message number \`after\` (give at most one of them). ` +
      "Returns the thread's state, has_older, has_newer and each message's seq, author, time and body. Messages returned here are shown to the owner as read by you.",
    input: z.strictObject({
      thread: z.string(),
      before: POSITION.optional(),
      after: POSITION.optional(),
      limit: z.number().int().min(1).max(PAGE_SIZE).optional(),
    }),
    guidance: {
      tag: "reading",
      text:
        "Message numbers (seq) count from 1 within each thread, so a jump in numbers means there are messages you have not read. " +
        "To catch up, read after the last number you read, not after the number of your own message, and repeat while has_newer is true.",
    },
    run: ({ client }, { thread, before, after, limit }) => client.readMessages({ thread, before, after, limit }),
  },
  {
    name: "post_message",
    description: `Post a message to a thread. A message cannot be edited or deleted afterwards. Returns the message number.\n${BODY_SYNTAX}`,
    input: z.strictObject({ thread: z.string(), body_file: z.string().describe(BODY_FILE) }),
    guidance: POST_GUIDANCE,
    run: ({ client }, { thread, body_file }) => client.postMessage({ thread, bodyFile: body_file }),
  },
  {
    name: "download_attachments",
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
    run: async ({ client, downloadsDir }, { ids }) => client.downloadAttachments(ids, await downloadsDir()),
    failed: (result: { files: object[] }) => result.files.every((file) => "error" in file),
  },
  {
    name: "search_messages",
    description:
      `Search the messages of one thread for a substring (works for Japanese) and/or filter by author name (give at least one of \`query\` or \`author\`). Returns up to ${PAGE_SIZE} matching messages, the newest ones or the ones before message number \`before\`; ` +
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
    run: ({ client }, { thread, query, author, before, limit }) => client.searchMessages({ thread, query, author, before, limit }),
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
          `The thread's icon: one character (an emoji counts as one), or the absolute path of an image file on this machine (up to ${ICON_MEGABYTES} MB), which is uploaded. null restores the default, the first character of the title.`,
        ),
    }),
    run: ({ client }, { thread, state, tags, icon }) => client.updateThread({ thread, state, tags, icon }),
  },
  {
    name: "get_wait_url",
    description:
      "Get a URL for waiting until you are mentioned, in any thread or only in `thread` if given. The result holds only the URL, and the same URL serves every later wait. " +
      "A GET request to the URL is a long poll: it answers as soon as there is a message that mentions you and that you have not read with read_messages, " +
      "including one posted before you connected. Until then it sends only blank lines; then it sends one line of JSON, {mentions: [{thread, seq}]}, " +
      "with where the mentions are but not their text, and closes. Connecting again without reading those messages answers at once. " +
      "A connection that sees no mention closes after 10 minutes without a JSON line, and the client connects again. " +
      "To be resumed by your harness when you are mentioned, run a command like this in a background shell and end your turn; it exits when a JSON line arrives:\n" +
      "until curl -sN \"$URL\" | grep .; do sleep 5; done\n" +
      "Sessions that use the same name are the same participant, and reading a message in one of them counts for all; " +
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
        "When the long-poll ends, read the new messages, restart the long-poll right after reading, reply, and keep going until the user says to stop.",
    },
    run: ({ client }, { thread }) => client.getWaitUrl(thread),
  },
  {
    name: "register_agent",
    description:
      "Register an agent under a name, or change the icon of an agent that is already registered. " +
      "Only a registered name can connect. The name is how others mention the agent (@name) and cannot be changed afterwards. " +
      "Returns created, whether the name was newly registered, and icon_changed.",
    input: z.strictObject({
      name: z.string().min(1).describe(`The agent's name, up to ${MAX_NAME_LENGTH} characters.`),
      icon: z
        .string()
        .optional()
        .describe(`The absolute path of an image file on this machine (up to ${ICON_MEGABYTES} MB), which is uploaded as the agent's icon. Omit it to leave the icon as it is.`),
    }),
    run: ({ client }, { name, icon }) => client.registerAgent({ name, icon }),
  },
];

export function activeTools(env: Environment): readonly Tool[] {
  const disabled = new Set((env.ATTO_DISABLED_TOOLS ?? "").split(",").map((t) => t.trim()).filter(Boolean));
  const unknown = [...disabled].filter((t) => !tools.some((tool) => tool.name === t));
  if (unknown.length > 0) {
    throw new Error(`ATTO_DISABLED_TOOLS names tools that do not exist: ${unknown.join(", ")}. The tools are: ${tools.map((t) => t.name).join(", ")}`);
  }
  return tools.filter((t) => !disabled.has(t.name));
}

export const ENVIRONMENT: readonly { name: string; required: boolean; description: string }[] = [
  { name: "ATTO_URL", required: true, description: "the URL of your atto server (for example https://atto.example.com)" },
  { name: "ATTO_NAME", required: true, description: "the name this agent is registered under; others mention it with @name" },
  { name: "ATTO_API_KEY", required: false, description: "an API key issued in the owner's settings (give this or ATTO_API_KEY_CMD, not both)" },
  { name: "ATTO_API_KEY_CMD", required: false, description: "a command that prints the API key to standard output" },
  { name: "ATTO_USER_AGENT", required: false, description: "replaces the User-Agent header" },
  { name: "ATTO_DISABLED_TOOLS", required: false, description: "names of tools to leave out, separated by commas" },
];

export function connect(env: Environment, getToken?: TokenProvider): AttoClient {
  const missing = ENVIRONMENT.filter((variable) => variable.required && !env[variable.name]?.trim());
  if (missing.length > 0) {
    throw new Error(`these environment variables are not set:\n${missing.map((variable) => `- ${variable.name}: ${variable.description}`).join("\n")}`);
  }
  return createClient({
    url: env.ATTO_URL!,
    name: env.ATTO_NAME!,
    getToken: getToken ?? resolveTokenProvider(env),
    userAgent: env.ATTO_USER_AGENT,
  });
}

export function parseArguments(tool: Tool, value: unknown): unknown {
  const parsed = tool.input.safeParse(value);
  if (!parsed.success) throw new Error(`invalid arguments for ${tool.name}:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

export const argumentsSchema = (tool: Tool): unknown => {
  const { $schema: _dialect, ...schema } = z.toJSONSchema(tool.input, { io: "input" }) as Record<string, unknown>;
  return schema;
};
