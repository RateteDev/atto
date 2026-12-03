import { dirname, join } from "node:path";

const entry = Bun.resolveSync("@yomilo/core", import.meta.dir);
const manifest: { version?: unknown } = await Bun.file(join(dirname(entry), "..", "package.json")).json();
if (typeof manifest.version !== "string") throw new Error(`@yomilo/core at ${entry} has no version`);

export const YOMILO_VERSION: string = manifest.version;
