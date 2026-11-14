import { createIcon } from "./Icon";
import { createIconButton } from "./IconButton";
import "./SidebarProfile.css";

export type SidebarProfile = {
  element: HTMLElement;
  /** 承認を待っているログインの要求の数。0なら印を出さない。 */
  setPending: (count: number) => void;
};

/**
 * サイドバーの下端。「スレッド」は新しいスレッドの画面へ、プロフィールは設定の画面へ進む。
 * 設定を開けない（アプリでない）ときは、プロフィールを置かない。
 */
export function createSidebarProfile(
  onNewThread: () => void,
  onSettings: (() => void) | null,
): SidebarProfile {
  const footer = document.createElement("footer");
  footer.className = "sidebar-profile";
  const newThread = document.createElement("button");
  newThread.type = "button";
  newThread.className = "sidebar-new-chat";
  const label = document.createElement("span");
  label.textContent = "スレッド";
  newThread.append(createIcon("newChat"), label);
  newThread.addEventListener("click", onNewThread);
  footer.append(newThread);
  const badge = document.createElement("span");
  badge.className = "sidebar-profile-badge";
  badge.hidden = true;
  let profile: HTMLButtonElement | null = null;
  if (onSettings) {
    profile = createIconButton("user", "設定を開く", "sidebar-profile-button");
    profile.addEventListener("click", onSettings);
    profile.append(badge);
    footer.append(profile);
  }
  return {
    element: footer,
    setPending(count) {
      badge.hidden = count === 0;
      badge.textContent = String(count);
      profile?.setAttribute("aria-label", count > 0 ? `設定を開く（ログインの承認待ち${count}件）` : "設定を開く");
    },
  };
}
