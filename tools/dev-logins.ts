// 手元のD1に、試作用の決まったトークンでログイン状態を作る。手元ではパスキーとキーの発行を通さずに試せるようにする。
// tools/manual と tools/seed の道具はこのトークン（KEYSの形はトークン→参加者ID）を使う。本番のD1には使わない。
import { spawnSync } from "node:child_process";

export const DEV_LOGINS = {
  "key-owner": { id: "owner", kind: "client", name: "所有者" },
  "key-agent-a": { id: "agent-a", kind: "api_key", name: "agent-a" },
  "key-agent-b": { id: "agent-b", kind: "api_key", name: "agent-b" },
  "key-claude-code": { id: "claude-code", kind: "api_key", name: "Claude Code" },
  "key-codex": { id: "codex", kind: "api_key", name: "Codex" },
} as const;

const sha256 = (t: string) => new Bun.CryptoHasher("sha256").update(t).digest("hex");
const q = (v: string) => `'${v.replaceAll("'", "''")}'`;
const now = Date.now();
const sql = Object.entries(DEV_LOGINS)
  .flatMap(([token, p]) => [
    p.id === "owner" ? "" : `INSERT OR IGNORE INTO participants (id, kind, name, icon, created_at) VALUES (${q(p.id)}, 'agent', ${q(p.name)}, NULL, ${now});`,
    `INSERT OR IGNORE INTO sessions (id, token_hash, kind, participant_id, name, created_at, last_used_at, expires_at) VALUES (${q(`ss_dev_${p.id}`)}, ${q(sha256(token))}, ${q(p.kind)}, ${q(p.id)}, ${q(p.name)}, ${now}, ${now}, NULL);`,
  ])
  .join("\n");
const r = spawnSync("bunx", ["wrangler", "d1", "execute", "itoguchi", "--local", "--command", sql], { stdio: "inherit" });
if (r.status !== 0) process.exit(r.status ?? 1);
console.log(`KEYS='${JSON.stringify(Object.fromEntries(Object.entries(DEV_LOGINS).map(([t, p]) => [t, p.id])))}'`);
