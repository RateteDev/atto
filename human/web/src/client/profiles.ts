import { createIcon } from "../components/Icon";
import { call } from "./api";
import { onFrame, onSync } from "./feed";
import type { Profile } from "./types";
import { mentionedIds, type Scan, scanMentions, sameMentions as sharedSameMentions, showOwnerAlias as sharedShowOwnerAlias } from "@atto/shared/mentions";
import { setTimeZone } from "./format";

let profiles = new Map<string, Profile>();
const listeners = new Set<() => void>();

let loaded = "";

export async function loadProfiles(): Promise<void> {
  const list = await call<Profile[]>("/api/participants");
  const text = JSON.stringify(list);
  if (text === loaded) return;
  loaded = text;
  profiles = new Map(list.map((p) => [p.id, p]));
  for (const { time_zone } of profiles.values()) if (time_zone) setTimeZone(time_zone);
  for (const listener of listeners) listener();
}

/** 読み直した参加者の一覧が前と違うときに呼ぶ。 */
export function onProfilesChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

onFrame((f) => {
  if (f.type === "participants") void loadProfiles();
});

onSync(() => {
  loadProfiles().catch((e: unknown) => console.warn("profiles resync failed", e));
});

export const knowsProfile = (id: string) => profiles.has(id);
export const profileOf = (id: string): Profile => profiles.get(id) ?? { id, kind: "agent", name: id, icon_url: null };
export const displayName = (id: string) => profileOf(id).name;
export const isHuman = (id: string) => profileOf(id).kind === "owner";
export const agentProfiles = () => [...profiles.values()].filter((p) => p.kind === "agent");

const callables = () => [...profiles.values()];

export const scan = (body: string): Scan => scanMentions(body, callables());

export const showOwnerAlias = (body: string): string => sharedShowOwnerAlias(body, callables());

export const ownerName = () => callables().find((p) => p.kind === "owner")?.name;

export const mentions = (body: string, id: string): boolean => mentionedIds(body, callables()).includes(id);

/** 2つの本文が呼びかける相手が同じか。判定はサーバーと同じもの（shared/mentions.ts）を使う。 */
export const sameMentions = (before: string, after: string): boolean => sharedSameMentions(before, after, callables());

/** 本文で@呼びかけたエージェントのID。既読の一覧で、呼んだのにまだ読んでいない相手を示すのに使う。 */
export function mentionedAgents(body: string): string[] {
  const agents = new Set(agentProfiles().map((p) => p.id));
  return mentionedIds(body, callables()).filter((id) => agents.has(id));
}

/** 顔の画像を持たない参加者は、所有者なら人、エージェントならロボットのアイコンで示す。地の色はCSSの --color-avatar-0〜5 の番号で、IDから決めて同じ人はいつも同じ色にする。 */
const AVATAR_TONES = 6;
export function toneOf(id: string): number {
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
