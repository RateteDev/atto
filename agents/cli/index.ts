import { AttoApiError, createDownloadDir, type TokenProvider } from "@atto/client";
import { activeTools, argumentsSchema, connect, ENVIRONMENT, instructionsFor, parseArguments, type Tool } from "@atto/client/tools";

export type RunCliOptions = {
  getToken?: TokenProvider;
  env?: Record<string, string | undefined>;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
};

const DOWNLOADS_PREFIX = "atto-cli-attachments-";
const HELP_FLAGS = new Set(["--help", "-h", "help"]);

const column = (rows: readonly (readonly [string, string])[]) => {
  const width = Math.max(...rows.map(([name]) => name.length));
  return rows.map(([name, text]) => `  ${name.padEnd(width)}  ${text}`);
};

const USAGE = [
  "Usage:",
  ...column([
    ["atto <command> '<arguments as JSON>'", "run a command; the result is printed as JSON"],
    ["atto <command> --help", "show a command's description and arguments"],
    ["atto --help", "show this help"],
  ]),
  "",
  "Environment:",
  ...column(ENVIRONMENT.map((variable) => [variable.name, `${variable.description}${variable.required ? " (required)" : ""}`])),
].join("\n");

const summaryOf = (description: string) => /^[\s\S]*?\.(?=\s|$)/.exec(description)?.[0] ?? description;

const commandList = (tools: readonly Tool[]) => ["Commands:", ...column(tools.map((t) => [t.name, summaryOf(t.description)]))].join("\n");

const commandHelp = (tool: Tool) =>
  [`Usage: atto ${tool.name} '<arguments as JSON>'`, "", tool.description, "", "Arguments (JSON Schema):", JSON.stringify(argumentsSchema(tool))].join("\n");

function argumentsOf(tool: Tool, rest: readonly string[]): unknown {
  if (rest.length > 1) throw new Error(`${tool.name} takes its arguments as one JSON value, but ${rest.length} were given`);
  let value: unknown;
  try {
    value = JSON.parse(rest[0] ?? "{}");
  } catch (e) {
    throw new Error(`the arguments of ${tool.name} are not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  return parseArguments(tool, value);
}

export async function runCli(argv: readonly string[], options: RunCliOptions = {}): Promise<number> {
  const env = options.env ?? process.env;
  const stdout = options.stdout ?? ((line: string) => console.log(line));
  const stderr = options.stderr ?? ((line: string) => console.error(line));
  const [command, ...rest] = argv;
  try {
    const tools = activeTools(env);
    if (command === undefined || HELP_FLAGS.has(command)) {
      const client = connect(env, options.getToken);
      const owner = await client.readOwner();
      stdout([USAGE, instructionsFor(tools, { name: client.name, owner }), commandList(tools)].join("\n\n"));
      return 0;
    }
    const tool = tools.find((t) => t.name === command);
    if (!tool) throw new Error(`unknown command: ${command}. The commands are: ${tools.map((t) => t.name).join(", ")}`);
    if (rest.length === 1 && HELP_FLAGS.has(rest[0]!)) {
      stdout(commandHelp(tool));
      return 0;
    }
    const args = argumentsOf(tool, rest);
    const client = connect(env, options.getToken);
    const result = await tool.run({ client, downloadsDir: () => createDownloadDir(DOWNLOADS_PREFIX) }, args);
    stdout(JSON.stringify(result));
    return tool.failed?.(result) ? 1 : 0;
  } catch (error) {
    const payload: Record<string, unknown> = { error: error instanceof Error ? error.message : String(error) };
    if (error instanceof AttoApiError) {
      payload.status = error.status;
      if (Array.isArray(error.data.problems)) payload.problems = error.data.problems;
    }
    stderr(JSON.stringify(payload));
    return 1;
  }
}

if (import.meta.main) {
  process.exit(await runCli(Bun.argv.slice(2)));
}
