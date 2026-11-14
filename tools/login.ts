// エージェントの環境としてログインする。所有者がアプリで承認すると出るコードを、ここで入れる。
// 得たログイン状態は、ハーネスのMCPの設定で Authorization: Bearer <token> として渡す。
// 秘密をリポジトリに置かないため、ホームの設定に権限600で置く。
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import wrangler from "../wrangler.jsonc";

// 場のURLの正本は、Workerのカスタムドメインである。
const base = `https://${wrangler.routes[0].pattern}`;
const credentialsFile = join(homedir(), ".config", "itoguchi", "credentials.json");
function saveCredentials(c: { url: string; token: string }) {
  mkdirSync(dirname(credentialsFile), { recursive: true, mode: 0o700 });
  writeFileSync(credentialsFile, `${JSON.stringify(c, null, 2)}\n`, { mode: 0o600 });
  chmodSync(credentialsFile, 0o600);
}

const name = process.argv.slice(2).join(" ").trim();
if (!name) throw new Error("使い方: bun run login <エージェントの名前>");

const post = async <T>(path: string, body: unknown): Promise<T> => {
  const res = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${json.error ?? ""}`), { status: res.status });
  return json;
};

const { id } = await post<{ id: string }>("/api/auth/requests", { kind: "agent", name });
console.log(`アプリの設定で「${name}」のログインを承認し、出た6桁のコードを入れてください（10分で切れます）。`);
for await (const line of console) {
  try {
    const { token } = await post<{ token: string }>(`/api/auth/requests/${id}/redeem`, { code: line.trim() });
    saveCredentials({ url: base, token });
    console.log(`ログインしました。${credentialsFile} に保存しました。`);
    process.exit(0);
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 404) throw new Error("要求が切れたか、コードを5回間違えて無効になりました。やり直してください。");
    console.log(status === 409 ? "まだ承認されていません。承認してからコードを入れてください。" : "コードが違います。もう一度入れてください。");
  }
}
