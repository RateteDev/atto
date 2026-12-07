import { call, errorText } from "../client/api";
import { haptic } from "../client/haptics";
import { play } from "../client/motion";
import { onSync } from "../client/feed";
import { agentProfiles, loadProfiles, onProfilesChange, profileOf } from "../client/profiles";
import type { ApiKey } from "../client/types";
import type { ConfirmRequest } from "../components/ConfirmDialog";
import { createPageHeader } from "../components/PageHeader";
import { type AgentDetailScreen, createAgentDetailScreen } from "./settings/AgentDetailScreen";
import { createAgentRegisterScreen } from "./settings/AgentRegisterScreen";
import { createAgentsScreen } from "./settings/AgentsScreen";
import { createApiKeyDetailScreen } from "./settings/ApiKeyDetailScreen";
import { createApiKeyScreen } from "./settings/ApiKeyScreen";
import { createApiKeysScreen } from "./settings/ApiKeysScreen";
import { createNavigation } from "./settings/navigation";
import { createPreferencesScreen, type PreferencesScreen } from "./settings/PreferencesScreen";
import { createRootScreen } from "./settings/RootScreen";
import { createSelfScreen, type SelfScreen } from "./settings/SelfScreen";
import type { SettingsScreen } from "./settings/types";
import "./SettingsPage.css";

const OWNER = "owner";

export type SettingsPage = {
  element: HTMLElement;
  /** 開いている下位ページを1つ閉じる。一覧にいて閉じられないときはfalseを返す。 */
  goBack: () => boolean;
  /** 閉じたあと、場の出来事を聞くのをやめる。 */
  dispose: () => void;
};

/**
 * 設定。一覧と下位ページは同じ領域へ入れ替えて示し、戻る操作は下位ページから一覧へ、一覧から設定の外へ進む。
 * 自分の名前とアイコンは場の出来事で読み直し、開いたままでも最新にする。
 */
export function createSettingsPage(callbacks: {
  onBack: () => void;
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
  let selfPage: SelfScreen | null = null;
  let preferencesPage: PreferencesScreen | null = null;
  let keyPage: { id: string; screen: SettingsScreen } | null = null;
  let agentPage: AgentDetailScreen | null = null;

  const apiKeysScreen = createApiKeysScreen({
    openIssue: () => navigation.push(createApiKeyScreen({ onError: showError, onIssued: () => void showKeys().catch(showError) })),
    open: openKey,
  });
  const agentsScreen = createAgentsScreen({
    openRegister: () => navigation.push(createAgentRegisterScreen({ onError: showError, onRegistered: (id) => void showRegistered(id).catch(showError) })),
    open: openAgent,
  });
  const root = createRootScreen(profileOf(OWNER), {
    openSelf,
    openAgents: () => {
      navigation.push(agentsScreen);
      void loadProfiles().catch(showError);
    },
    openApiKeys: () => {
      navigation.push(apiKeysScreen);
      void showKeys().catch(showError);
    },
    openPreferences,
    onError: showError,
  });

  function openPreferences(): void {
    const screen = createPreferencesScreen(profileOf(OWNER), showError);
    preferencesPage = screen;
    navigation.push(screen);
  }

  function openSelf(): void {
    const screen = createSelfScreen(profileOf(OWNER), showError);
    selfPage = screen;
    navigation.push(screen);
  }

  function openAgent(id: string): void {
    agentPage = createAgentDetailScreen(profileOf(id), showError);
    navigation.push(agentPage);
  }

  async function showRegistered(id: string): Promise<void> {
    await loadProfiles();
    navigation.back();
    openAgent(id);
  }

  function openKey(id: string): void {
    const entry = keys.find((k) => k.id === id);
    if (!entry) return;
    const screen = createApiKeyDetailScreen(entry, {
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
    apiKeysScreen.setList(keys);
    if (keyPage && !keys.some((k) => k.id === keyPage?.id)) {
      const { screen } = keyPage;
      keyPage = null;
      if (navigation.current() === screen) navigation.back();
    }
  }

  function showProfiles(): void {
    root.setProfile(profileOf(OWNER));
    selfPage?.setProfile(profileOf(OWNER));
    preferencesPage?.setProfile(profileOf(OWNER));
    agentsScreen.setList(agentProfiles());
    agentPage?.refresh();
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

  const stopProfiles = onProfilesChange(showProfiles);
  const stopSync = onSync(() => void showKeys().catch((e: unknown) => console.warn("keys resync failed", e)));
  showProfiles();
  void loadProfiles().catch(showError);
  void showKeys().catch(showError);

  return {
    element: page,
    goBack: navigation.back,
    dispose: () => {
      stopProfiles();
      stopSync();
    },
  };
}
