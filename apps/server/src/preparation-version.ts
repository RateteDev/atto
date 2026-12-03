import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const core = Bun.resolveSync("@yomilo/core", import.meta.dir);
const manifest: { version?: unknown } = JSON.parse(readFileSync(join(dirname(core), "..", "package.json"), "utf8"));
if (typeof manifest.version !== "string") throw new Error(`@yomilo/core at ${core} has no version`);

const article = dirname(Bun.resolveSync("@itoguchi/article/yomilo", import.meta.dir));
const sources = [
  ...readdirSync(article)
    .filter((name) => name.endsWith(".ts"))
    .sort()
    .map((name) => join(article, name)),
  join(import.meta.dir, "prepare.ts"),
];
const digest = createHash("sha256");
for (const file of sources) digest.update(readFileSync(file));

export const PREPARATION_VERSION = `${manifest.version}+${digest.digest("hex").slice(0, 12)}`;
