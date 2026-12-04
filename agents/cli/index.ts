import {
  AttoApiError,
  createClient,
  createDownloadDir,
  resolveTokenProvider,
  type TokenProvider,
} from "@atto/client";
import { PAGE_SIZE } from "@atto/shared/paging";
import { DEFAULT_MAX_TOTAL_BYTES, formatPostsOutput } from "./format";

export type RunCliOptions = {
  getToken?: TokenProvider;
  env?: Record<string, string | undefined>;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
  readStdin?: () => Promise<string>;
};

const HELP_TEXT = `Usage: atto <command> [args] [options]

Environment:
  ATTO_URL          Server URL (required)
  ATTO_NAME         Agent participant name (required)
  ATTO_API_KEY      Static API key (mutually exclusive with ATTO_API_KEY_CMD)
  ATTO_API_KEY_CMD  Command printing API token to stdout (mutually exclusive with ATTO_API_KEY)
  ATTO_USER_AGENT   Custom User-Agent header (optional)

Commands:
  owner
  list [--state open|archived|all]
  read <thread> [--after <seq> | --before <seq>] [--limit <1..${PAGE_SIZE}>] [--max-post-bytes <n>] [--max-bytes <n>] [--out <path>]
  post <thread> (--body-file <path> | --stdin) (--after <seq> | --force)
      Note: pass the triggering mention seq to --after (do not update to latest seq before posting).
  create (--body-file <path> | --stdin) [--tag <tag>]...
  search <thread> [--query <text>] [--author <name> | --self] [--before <seq>] [--limit <1..${PAGE_SIZE}>] [--max-post-bytes <n>] [--max-bytes <n>] [--out <path>]
  attachment <id>... [--dir <path>]
  update <thread> [--state open|archived] [--tag <tag>]... [--clear-tags] [--icon <char|path> | --clear-icon]
  wait-url [--thread <thread>]
  set-icon <path>
  instructions
`;

class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

type ParsedFlags = {
  positionals: string[];
  values: Map<string, string[]>;
  booleans: Set<string>;
};

function parseArgs(argv: readonly string[], valueFlags: ReadonlySet<string>, boolFlags: ReadonlySet<string>): ParsedFlags {
  const positionals: string[] = [];
  const values = new Map<string, string[]>();
  const booleans = new Set<string>();
  let endOfFlags = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!endOfFlags && arg === "--") {
      endOfFlags = true;
      continue;
    }
    if (!endOfFlags && arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      const name = eq === -1 ? arg : arg.slice(0, eq);
      const inline = eq === -1 ? undefined : arg.slice(eq + 1);
      if (boolFlags.has(name)) {
        if (inline !== undefined) throw new UsageError(`option ${name} does not take a value`);
        booleans.add(name);
        continue;
      }
      if (valueFlags.has(name)) {
        const value = inline !== undefined ? inline : argv[++i];
        if (value === undefined) throw new UsageError(`option ${name} requires a value`);
        const list = values.get(name) ?? [];
        list.push(value);
        values.set(name, list);
        continue;
      }
      throw new UsageError(`unknown option: ${name}`);
    }
    if (!endOfFlags && arg.startsWith("-") && arg.length > 1) {
      throw new UsageError(`unknown option: ${arg}`);
    }
    positionals.push(arg);
  }
  return { positionals, values, booleans };
}

function singleValue(parsed: ParsedFlags, name: string): string | undefined {
  const list = parsed.values.get(name);
  if (!list || list.length === 0) return undefined;
  if (list.length > 1) throw new UsageError(`option ${name} must not be given more than once`);
  return list[0];
}

function parseNonNegInt(raw: string | undefined, name: string): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) throw new UsageError(`${name} must be a non-negative integer`);
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) throw new UsageError(`${name} is out of range`);
  return n;
}

function parsePosInt(raw: string | undefined, name: string, max?: number): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw)) throw new UsageError(`${name} must be a positive integer`);
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1 || (max !== undefined && n > max)) {
    throw new UsageError(max !== undefined ? `${name} must be an integer between 1 and ${max}` : `${name} must be a positive integer`);
  }
  return n;
}

function requireExactPositionals(parsed: ParsedFlags, count: number, usage: string): string[] {
  if (parsed.positionals.length !== count) {
    throw new UsageError(`expected ${usage}`);
  }
  return parsed.positionals;
}

async function resolveBodyInput(
  parsed: ParsedFlags,
  readStdin: () => Promise<string>,
): Promise<{ body?: string; bodyFile?: string; baseDir?: string }> {
  const bodyFile = singleValue(parsed, "--body-file");
  const useStdin = parsed.booleans.has("--stdin");
  if (bodyFile !== undefined && useStdin) {
    throw new UsageError("give either --body-file or --stdin, not both");
  }
  if (bodyFile === undefined && !useStdin) {
    throw new UsageError("give either --body-file <path> or --stdin");
  }
  if (bodyFile !== undefined) {
    return { bodyFile };
  }
  return { body: await readStdin(), baseDir: process.cwd() };
}

async function defaultReadStdin(): Promise<string> {
  return new Response(Bun.stdin.stream()).text();
}

function buildClient(options: RunCliOptions) {
  const env = options.env ?? process.env;
  const url = env.ATTO_URL?.trim();
  const name = env.ATTO_NAME?.trim();
  const missing: string[] = [];
  if (!url) missing.push("ATTO_URL");
  if (!name) missing.push("ATTO_NAME");
  if (missing.length > 0) {
    throw new UsageError(`required environment variables are not set: ${missing.join(", ")}`);
  }
  const getToken = options.getToken ?? resolveTokenProvider(env);
  return createClient({
    url: url!,
    name: name!,
    getToken,
    userAgent: env.ATTO_USER_AGENT,
  });
}

export async function runCli(argv: readonly string[], options: RunCliOptions = {}): Promise<number> {
  const stdout = options.stdout ?? ((line: string) => console.log(line));
  const stderr = options.stderr ?? ((line: string) => console.error(line));
  const readStdin = options.readStdin ?? defaultReadStdin;

  const [command, ...rest] = argv;
  if (!command || command === "help" || command === "--help" || command === "-h") {
    stdout(HELP_TEXT.trimEnd());
    return 0;
  }

  try {
    const client = buildClient(options);

    switch (command) {
      case "owner": {
        const parsed = parseArgs(rest, new Set(), new Set());
        requireExactPositionals(parsed, 0, "no positional arguments");
        stdout(JSON.stringify(await client.readOwner()));
        return 0;
      }

      case "list": {
        const parsed = parseArgs(rest, new Set(["--state"]), new Set());
        requireExactPositionals(parsed, 0, "no positional arguments");
        const state = singleValue(parsed, "--state") ?? "open";
        if (state !== "open" && state !== "archived" && state !== "all") {
          throw new UsageError("--state must be open, archived or all");
        }
        stdout(JSON.stringify(await client.listThreads(state)));
        return 0;
      }

      case "read": {
        const parsed = parseArgs(
          rest,
          new Set(["--after", "--before", "--limit", "--max-post-bytes", "--max-bytes", "--out"]),
          new Set(),
        );
        const [thread] = requireExactPositionals(parsed, 1, "<thread>");
        const after = parseNonNegInt(singleValue(parsed, "--after"), "--after");
        const before = parseNonNegInt(singleValue(parsed, "--before"), "--before");
        if (after !== undefined && before !== undefined) {
          throw new UsageError("give either --after or --before, not both");
        }
        const limit = parsePosInt(singleValue(parsed, "--limit"), "--limit", PAGE_SIZE);
        const maxPostBytes = parsePosInt(singleValue(parsed, "--max-post-bytes"), "--max-post-bytes");
        const maxTotalBytes = parsePosInt(singleValue(parsed, "--max-bytes"), "--max-bytes");
        const outPath = singleValue(parsed, "--out");
        const result = await client.readThread({ thread: thread!, after, before, limit });
        const output = await formatPostsOutput(result, { maxPostBytes, maxTotalBytes, outPath });
        stdout(JSON.stringify(output));
        return 0;
      }

      case "post": {
        const parsed = parseArgs(rest, new Set(["--body-file", "--after"]), new Set(["--stdin", "--force"]));
        const [thread] = requireExactPositionals(parsed, 1, "<thread>");
        const after = parseNonNegInt(singleValue(parsed, "--after"), "--after");
        const force = parsed.booleans.has("--force");
        if (after !== undefined && force) {
          throw new UsageError("give either --after <seq> or --force, not both");
        }
        if (after === undefined && !force) {
          throw new UsageError("give either --after <seq> (the triggering mention seq) or --force");
        }
        const bodyInput = await resolveBodyInput(parsed, readStdin);
        const result = await client.postMessage({
          thread: thread!,
          ...bodyInput,
          noSelfPostAfter: force ? undefined : after,
        });
        stdout(JSON.stringify(result));
        return 0;
      }

      case "create": {
        const parsed = parseArgs(rest, new Set(["--body-file", "--tag"]), new Set(["--stdin"]));
        requireExactPositionals(parsed, 0, "no positional arguments");
        const bodyInput = await resolveBodyInput(parsed, readStdin);
        const tags = parsed.values.get("--tag") ?? [];
        const result = await client.createThread({ ...bodyInput, tags });
        stdout(JSON.stringify(result));
        return 0;
      }

      case "search": {
        const parsed = parseArgs(
          rest,
          new Set(["--query", "--author", "--before", "--limit", "--max-post-bytes", "--max-bytes", "--out"]),
          new Set(["--self"]),
        );
        const [thread] = requireExactPositionals(parsed, 1, "<thread>");
        const query = singleValue(parsed, "--query");
        const authorArg = singleValue(parsed, "--author");
        const self = parsed.booleans.has("--self");
        if (authorArg !== undefined && self) {
          throw new UsageError("give either --author or --self, not both");
        }
        const author = self ? client.name : authorArg;
        if (query === undefined && author === undefined) {
          throw new UsageError("give at least one of --query, --author or --self");
        }
        const before = parseNonNegInt(singleValue(parsed, "--before"), "--before");
        const limit = parsePosInt(singleValue(parsed, "--limit"), "--limit", PAGE_SIZE);
        const maxPostBytes = parsePosInt(singleValue(parsed, "--max-post-bytes"), "--max-post-bytes");
        const maxTotalBytes = parsePosInt(singleValue(parsed, "--max-bytes"), "--max-bytes");
        const outPath = singleValue(parsed, "--out");
        const result = await client.search({ thread: thread!, query, author, before, limit });
        const output = await formatPostsOutput(result, { maxPostBytes, maxTotalBytes, outPath });
        stdout(JSON.stringify(output));
        return 0;
      }

      case "attachment": {
        const parsed = parseArgs(rest, new Set(["--dir"]), new Set());
        if (parsed.positionals.length === 0 || parsed.positionals.length > PAGE_SIZE) {
          throw new UsageError(`give between 1 and ${PAGE_SIZE} attachment ids`);
        }
        if (new Set(parsed.positionals).size !== parsed.positionals.length) {
          throw new UsageError("attachment ids must not repeat");
        }
        const dir = singleValue(parsed, "--dir") ?? (await createDownloadDir("atto-cli-attachments-"));
        const result = await client.downloadAttachments(parsed.positionals, dir);
        stdout(JSON.stringify(result));
        return result.files.every((f) => "error" in f) ? 1 : 0;
      }

      case "update": {
        const parsed = parseArgs(
          rest,
          new Set(["--state", "--tag", "--icon"]),
          new Set(["--clear-tags", "--clear-icon"]),
        );
        const [thread] = requireExactPositionals(parsed, 1, "<thread>");
        const stateRaw = singleValue(parsed, "--state");
        if (stateRaw !== undefined && stateRaw !== "open" && stateRaw !== "archived") {
          throw new UsageError("--state must be open or archived");
        }
        const tagValues = parsed.values.get("--tag");
        const clearTags = parsed.booleans.has("--clear-tags");
        if (tagValues && clearTags) throw new UsageError("give either --tag or --clear-tags, not both");
        const tags = clearTags ? [] : tagValues;
        const iconVal = singleValue(parsed, "--icon");
        const clearIcon = parsed.booleans.has("--clear-icon");
        if (iconVal !== undefined && clearIcon) throw new UsageError("give either --icon or --clear-icon, not both");
        const icon = clearIcon ? null : iconVal;
        if (stateRaw === undefined && tags === undefined && icon === undefined) {
          throw new UsageError("specify at least one of --state, --tag, --clear-tags, --icon or --clear-icon");
        }
        const result = await client.updateThread({
          thread: thread!,
          state: stateRaw as "open" | "archived" | undefined,
          tags,
          icon,
        });
        stdout(JSON.stringify(result));
        return 0;
      }

      case "wait-url": {
        const parsed = parseArgs(rest, new Set(["--thread"]), new Set());
        requireExactPositionals(parsed, 0, "no positional arguments");
        const thread = singleValue(parsed, "--thread");
        stdout(JSON.stringify(await client.getWaitUrl(thread)));
        return 0;
      }

      case "set-icon": {
        const parsed = parseArgs(rest, new Set(), new Set());
        const [iconPath] = requireExactPositionals(parsed, 1, "<icon-path>");
        stdout(JSON.stringify(await client.setIcon(iconPath!)));
        return 0;
      }

      case "instructions": {
        const parsed = parseArgs(rest, new Set(), new Set());
        requireExactPositionals(parsed, 0, "no positional arguments");
        const owner = await client.readOwner();
        stdout(
          JSON.stringify({
            name: client.name,
            mentioned_as: `@${client.name}`,
            owner: owner.name,
            time_zone: owner.time_zone,
            owner_preferences: owner.preferences,
            default_max_bytes: DEFAULT_MAX_TOTAL_BYTES,
            rules: {
              immutable_posts: "Agents cannot edit or delete posts; a correction is a new post.",
              mentions: "Write @name followed by a half-width space, newline, or end of body. Mention the owner with @owner.",
              post_guard: "Pass the triggering mention seq to --after (do not replace with latest seq before posting); use --force only for intentional consecutive posts.",
            },
          }),
        );
        return 0;
      }

      default:
        throw new UsageError(`unknown command: ${command}`);
    }
  } catch (error) {
    if (error instanceof AttoApiError) {
      const payload: Record<string, unknown> = {
        error: error.message,
        status: error.status,
      };
      if (typeof error.data.seq === "number") payload.seq = error.data.seq;
      if (Array.isArray(error.data.problems)) payload.problems = error.data.problems;
      stderr(JSON.stringify(payload));
      return error.status === 409 ? 2 : 1;
    }
    const message = error instanceof Error ? error.message : String(error);
    stderr(JSON.stringify({ error: message }));
    return 1;
  }
}

if (import.meta.main) {
  const code = await runCli(Bun.argv.slice(2));
  process.exit(code);
}
