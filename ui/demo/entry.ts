// Artifact版の入口。代わりのサーバーを差し込んでから、本物の画面のコードを読み込む。
import { install, seed, setProfiles, setYomilo } from "./server";
import { loadYomilo } from "./yomilo/load";
import { AVATARS } from "./avatars";
import { DIAGRAM_PNG } from "./diagram";

const w = window as unknown as { __THREADS_KEY__?: string; __THREADS_MEMORY_ROUTER__?: boolean };
w.__THREADS_KEY__ = "demo";
w.__THREADS_MEMORY_ROUTER__ = true;
install();
setYomilo(await loadYomilo());
await seed(DIAGRAM_PNG);
setProfiles([
  { name: "owner", display_name: "Ratete", avatar: AVATARS.owner, kind: "human" },
  { name: "claude-code", display_name: "Claude Code", avatar: AVATARS.claude, kind: "agent" },
  { name: "codex", display_name: "Codex", avatar: AVATARS.codex, kind: "agent" },
]);
await import("../main");
