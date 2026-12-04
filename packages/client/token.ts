export type TokenProvider = () => Promise<string>;

export function resolveTokenProvider(env: Record<string, string | undefined> = process.env): TokenProvider {
  const key = env.ATTO_API_KEY?.trim() ?? "";
  const cmd = env.ATTO_API_KEY_CMD?.trim() ?? "";
  if (key && cmd) {
    throw new Error("ATTO_API_KEY and ATTO_API_KEY_CMD cannot both be set");
  }
  if (!key && !cmd) {
    throw new Error("either ATTO_API_KEY or ATTO_API_KEY_CMD must be set");
  }
  if (key) {
    return async () => key;
  }
  return async () => {
    const proc = Bun.spawn(["sh", "-c", cmd], { stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (exitCode !== 0) {
      const detail = stderr.trim();
      throw new Error(detail ? `ATTO_API_KEY_CMD exited with code ${exitCode}: ${detail}` : `ATTO_API_KEY_CMD exited with code ${exitCode}`);
    }
    const token = stdout.trim();
    if (!token) {
      throw new Error("ATTO_API_KEY_CMD returned an empty token");
    }
    return token;
  };
}
