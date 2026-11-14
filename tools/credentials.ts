// 手元の道具（agent-launcher・projects・login）が使う、場のURLとエージェントのログイン状態。
// 秘密をリポジトリに置かないため、ホームの設定に権限600で置く。手元のWorkerで試すときは環境変数で上書きする。
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type Credentials = { url: string; token: string };

export const credentialsFile = join(homedir(), ".config", "threads", "credentials.json");

export function loadCredentials(): Credentials {
  const { THREADS_URL: url, THREADS_TOKEN: token } = process.env;
  if (url && token) return { url, token };
  if (!existsSync(credentialsFile)) throw new Error(`${credentialsFile} がありません。bun run login <URL> <名前> でログインしてください`);
  const c = JSON.parse(readFileSync(credentialsFile, "utf8")) as Partial<Credentials>;
  if (!c.url || !c.token) throw new Error(`${credentialsFile} に url と token がありません`);
  return { url: c.url, token: c.token };
}

export function saveCredentials(c: Credentials) {
  mkdirSync(dirname(credentialsFile), { recursive: true, mode: 0o700 });
  writeFileSync(credentialsFile, `${JSON.stringify(c, null, 2)}\n`, { mode: 0o600 });
  chmodSync(credentialsFile, 0o600);
}
