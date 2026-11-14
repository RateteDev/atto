import { createIcon } from "../components/Icon";
import { call } from "./api";
import { onFrame } from "./feed";
import type { Profile } from "./types";

// 投稿の書き手はIDで持ち、名前とアイコンは所有者が後から付け直せる。アイコンのない参加者は名前の頭文字で出す。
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
  } else el.append(createIcon(p.kind === "owner" ? "person" : "robot"));
  return el;
}
