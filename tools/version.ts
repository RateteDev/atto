// 画面の「バージョン」に出す文字列。コミットの短い識別子で、未コミットの変更を含む束には -dirty が付く。
export async function buildVersion(): Promise<string> {
  const proc = Bun.spawn(["git", "describe", "--always", "--dirty"], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`git describe failed: ${err.trim()}`);
  return out.trim();
}
