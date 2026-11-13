// 新しいスレッドで選べるリポジトリを、このリポジトリと同じ階層にあるGitのリポジトリで置き換える。
// Workerは手元のファイルを見られないため、手元でこれを走らせて一覧を登録する。
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const reposRoot = join(import.meta.dir, "..", "..");

export async function syncProjects(base: string, key: string): Promise<string[]> {
  const names = readdirSync(reposRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(reposRoot, d.name, ".git")))
    .map((d) => d.name)
    .sort();
  const res = await fetch(`${base}/api/projects`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ names }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return names;
}

if (import.meta.main) {
  const key = process.env.THREADS_KEY;
  if (!key) throw new Error("THREADS_KEY is required (an API key from .dev.vars)");
  const names = await syncProjects(process.env.BASE ?? "http://127.0.0.1:8799", key);
  console.log(`registered ${names.length} projects: ${names.join(", ")}`);
}
