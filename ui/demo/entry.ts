// Artifact版の入口。代わりのサーバーを差し込んでから、本物の画面のコードを読み込む。
import { install, seed, setProfiles, setYomilo } from "./server";
import { loadYomilo } from "./yomilo/load";
import { AVATARS } from "./avatars";
import { DIAGRAM_PNG } from "./diagram";

const w = window as unknown as { __ITOGUCHI_MEMORY_ROUTER__?: boolean };
w.__ITOGUCHI_MEMORY_ROUTER__ = true;
install();
setYomilo(await loadYomilo());
await seed(DIAGRAM_PNG);
setProfiles([
  { id: "owner", name: "Ratete", icon_url: AVATARS.owner, kind: "owner", time_zone: "Asia/Tokyo", preferences: "" },
  { id: "claude-code", name: "Claude Code", icon_url: AVATARS.claude, kind: "agent" },
  { id: "codex", name: "Codex", icon_url: AVATARS.codex, kind: "agent" },
]);
await import("../main");
