import { createIcon } from "../components/Icon";
import { call } from "./api";
import { onFrame } from "./feed";
import type { Profile } from "./types";
import { mentionedNames, mentionPattern as sharedMentionPattern } from "../../shared/mentions";

// 投稿の書き手はIDで持ち、名前とアイコンは所有者が後から付け直せる。
let profiles = new Map<string, Profile>();
const listeners = new Set<() => void>();

export async function loadProfiles(): Promise<void> {
  profiles = new Map((await call<Profile[]>("/api/participants")).map((p) => [p.id, p]));
  for (const listener of listeners) listener();
}

/** 名前やアイコンを読み直したあとに呼ぶ。 */
export function onProfilesChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

onFrame((f) => {
  if (f.type === "participants") void loadProfiles();
});

export const knowsProfile = (id: string) => profiles.has(id);
export const profileOf = (id: string): Profile => profiles.get(id) ?? { id, kind: "agent", name: id, icon_url: null };
export const displayName = (id: string) => profileOf(id).name;
export const isHuman = (id: string) => profileOf(id).kind === "owner";
/** 外の連携からの知らせの書き手。会話の参加者ではない。 */
export const isSystem = (id: string) => profileOf(id).kind === "system";
export const agentProfiles = () => [...profiles.values()].filter((p) => p.kind === "agent");

/** 本文の@呼びかけになる名前。サーバーが起こすときと同じく、所有者とエージェントの今の名前で呼ばれる。 */
const mentionNames = () => [...profiles.values()].filter((p) => p.kind !== "system").map((p) => p.name);

/** 本文の@呼びかけを見つける式。判定はサーバーと同じもの（shared/mentions.ts）を使い、色の付いた呼びかけは必ず相手に届くようにする。 */
export const mentionPattern = (): RegExp | null => sharedMentionPattern(mentionNames());

/** 2つの本文が呼びかける相手が同じか。順番と英字の大小は問わない。投稿を直すときに、呼びかける相手が元と変わっていないかを確かめるのに使う。 */
export function sameMentions(before: string, after: string): boolean {
  const key = (body: string) => mentionedNames(body, mentionNames()).map((name) => name.toLowerCase()).sort().join("\n");
  return key(before) === key(after);
}

/** 本文で@呼びかけたエージェントのID。既読の一覧で、呼んだのにまだ読んでいない相手を示すのに使う。 */
export function mentionedAgents(body: string): string[] {
  const byName = new Map(agentProfiles().map((p) => [p.name, p.id]));
  return mentionedNames(body, mentionNames()).flatMap((name) => byName.get(name) ?? []);
}

/** 顔の画像を持たない参加者は、所有者なら人、エージェントならロボットのアイコンで示す。地の色はCSSの --color-avatar-0〜5 の番号で、IDから決めて同じ人はいつも同じ色にする。 */
const AVATAR_TONES = 6;
function toneOf(id: string): number {
  let hash = 0;
  for (const c of id) hash = (hash * 31 + c.codePointAt(0)!) >>> 0;
  return hash % AVATAR_TONES;
}

export function createAvatar(id: string): HTMLElement {
  const p = profileOf(id);
  const el = document.createElement("span");
  el.className = "avatar";
  el.dataset.kind = p.kind === "owner" ? "human" : "agent";
  el.dataset.tone = String(toneOf(p.id));
  el.setAttribute("aria-hidden", "true");
  if (p.icon_url) {
    const img = document.createElement("img");
    img.src = p.icon_url;
    img.alt = "";
    el.append(img);
  } else el.append(createIcon(p.kind === "owner" ? "person" : p.kind === "system" ? "plugin" : "robot"));
  return el;
}
