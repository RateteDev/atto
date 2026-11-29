import { call, errorText } from "../client/api";
import { haptic } from "../client/haptics";
import { play } from "../client/motion";
import { onProfilesChange, profileOf } from "../client/profiles";
import type { ApiKey } from "../client/types";
import type { ConfirmRequest } from "../components/ConfirmDialog";
import { createPageHeader } from "../components/PageHeader";
import { createAgentsScreen } from "./settings/AgentsScreen";
import { createApiKeyDetailScreen } from "./settings/ApiKeyDetailScreen";
import { createApiKeyScreen } from "./settings/ApiKeyScreen";
import { createNavigation } from "./settings/navigation";
import { createParticipantScreen, type ParticipantScreen } from "./settings/ParticipantScreen";
import { createRootScreen } from "./settings/RootScreen";
import type { SettingsScreen } from "./settings/types";
import "./SettingsPage.css";

export type SettingsPage = {
  element: HTMLElement;
  /** 開いている下位ページを1つ閉じる。一覧にいて閉じられないときはfalseを返す。 */
  goBack: () => boolean;
  /** 閉じたあと、場の出来事を聞くのをやめる。 */
  dispose: () => void;
};

/**
 * 設定。一覧と下位ページは同じ領域へ入れ替えて示し、戻る操作は下位ページから一覧へ、一覧から設定の外へ進む。
 * 参加者と発行済みのAPIキーは場の出来事で読み直し、開いたままでも最新にする。
 */
export function createSettingsPage(callbacks: {
  onBack: () => void;
  onLogout: () => void;
  confirm: (request: ConfirmRequest) => void;
}): SettingsPage {
  const page = document.createElement("section");
  page.className = "settings-page";
  page.setAttribute("aria-label", "設定");
  const header = createPageHeader("設定", () => {
    if (!navigation.back()) callbacks.onBack();
  });
  const scroll = document.createElement("div");
  scroll.className = "settings-page-scroll";
  const problem = document.createElement("p");
  problem.className = "settings-page-problem";
  problem.setAttribute("role", "alert");
  problem.hidden = true;
  page.append(header.element, problem, scroll);
  const showError = (e: unknown) => {
    problem.textContent = errorText(e);
    problem.hidden = false;
    play(problem, "shake");
    haptic("reject");
  };

  let keys: ApiKey[] = [];
  let participantPage: { id: string; screen: ParticipantScreen } | null = null;
  let keyPage: { id: string; screen: SettingsScreen } | null = null;

  const agentsScreen = createAgentsScreen({
    openIssue: () => navigation.push(createApiKeyScreen(showError)),
    open: openKey,
  });
  const root = createRootScreen({
    openSelf: () => openParticipant("owner"),
    openAgents: () => navigation.push(agentsScreen),
    logout: () =>
      callbacks.confirm({
        title: "ログアウト",
        message: "この端末のログインを取り消します。もう一度使うときは、アクセスキーでログインします。",
        action: "ログアウト",
        onConfirm: callbacks.onLogout,
      }),
  });

  function openParticipant(id: string): void {
    const screen = createParticipantScreen(profileOf(id), showError);
    participantPage = { id, screen };
    navigation.push(screen);
  }

  function openKey(id: string): void {
    const entry = keys.find((k) => k.id === id);
    if (!entry) return;
    const screen = createApiKeyDetailScreen(entry, {
      openParticipant: () => openParticipant(entry.participant_id),
      confirm: callbacks.confirm,
      onRemove: async () => {
        try {
          await call(`/api/keys/${id}`, { method: "DELETE" });
          await showKeys();
        } catch (e) {
          showError(e);
        }
      },
    });
    keyPage = { id, screen };
    navigation.push(screen);
  }

  async function showKeys(): Promise<void> {
    keys = await call<ApiKey[]>("/api/keys");
    agentsScreen.setList(keys);
    if (keyPage && !keys.some((k) => k.id === keyPage?.id)) {
      const { screen } = keyPage;
      keyPage = null;
      if (navigation.current() === screen) navigation.back();
    }
  }

  function showProfiles(): void {
    root.setSelfName(profileOf("owner").name);
    if (participantPage) participantPage.screen.setProfile(profileOf(participantPage.id));
  }

  /** 一覧へ戻ったときに、スクロールの位置を元へ戻す。 */
  const positions = new Map<SettingsScreen, number>();
  let shown: SettingsScreen = root;
  function show(next: SettingsScreen, direction: "forward" | "back"): void {
    positions.set(shown, scroll.scrollTop);
    shown = next;
    header.setTitle(next.title);
    scroll.replaceChildren(next.element);
    // 下位ページは右から入り、戻るときは左から入って、どちらへ進んだかを動きで示す。
    play(next.element, direction);
    scroll.scrollTop = positions.get(next) ?? 0;
    problem.hidden = true;
  }
  const navigation = createNavigation<SettingsScreen>(root, show);
  scroll.append(root.element);

  // APIキーの発行は参加者を変えるので、参加者が変わったらキーの一覧も読み直す。
  const stop = onProfilesChange(() => {
    showProfiles();
    void showKeys().catch(showError);
  });
  showProfiles();
  void showKeys().catch(showError);

  return {
    element: page,
    goBack: navigation.back,
    dispose: stop,
  };
}
