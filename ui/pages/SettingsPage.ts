import { call, errorText, postJson } from "../client/api";
import { onFrame } from "../client/feed";
import { haptic } from "../client/haptics";
import { play } from "../client/motion";
import { onProfilesChange, profileOf } from "../client/profiles";
import type { Environment, Integration, LoginRequest } from "../client/types";
import type { ConfirmRequest } from "../components/ConfirmDialog";
import { createPageHeader } from "../components/PageHeader";
import { createAgentLoginScreen, createAgentsScreen } from "./settings/AgentsScreen";
import { createApiKeyScreen } from "./settings/ApiKeyScreen";
import { createEnvironmentDetailScreen } from "./settings/EnvironmentDetailScreen";
import {
  createIntegrationAddScreen,
  createIntegrationDetailScreen,
  createIntegrationsScreen,
  type IntegrationDetailScreen,
} from "./settings/IntegrationsScreen";
import { createNavigation } from "./settings/navigation";
import { createParticipantScreen, type ParticipantScreen } from "./settings/ParticipantScreen";
import { createRequestScreen, type RequestScreen } from "./settings/RequestScreen";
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
 * 所有者のアプリだけが開ける設定。一覧と下位ページは同じ領域へ入れ替えて示し、戻る操作は下位ページから一覧へ、一覧から設定の外へ進む。
 * ログインの要求と、接続済みのエージェント・ログイン中のブラウザは場の出来事で読み直し、開いたままでも最新にする。
 */
export function createSettingsPage(callbacks: {
  /** 開いてすぐ、このログインの要求の承認の画面へ進む。通知から開いたときに使う。 */
  initialRequest?: string;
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

  /** 承認して出たコード。要求した側が入れるまで、この画面で示し続ける。 */
  const codes = new Map<string, string>();
  let requests: LoginRequest[] = [];
  let environments: Environment[] = [];
  let requestPage: { id: string; screen: RequestScreen } | null = null;
  let participantPage: { id: string; screen: ParticipantScreen } | null = null;
  let environmentPage: { id: string; screen: SettingsScreen } | null = null;
  let integrationList: Integration[] = [];
  let integrationPage: { id: string; screen: IntegrationDetailScreen } | null = null;

  const agentLoginScreen = createAgentLoginScreen(openRequest);
  const agentsScreen = createAgentsScreen({
    openApiKey: () => navigation.push(createApiKeyScreen(showError)),
    openLogin: () => navigation.push(agentLoginScreen),
    open: openEnvironment,
  });
  const integrationsScreen = createIntegrationsScreen({
    open: openIntegration,
    add: () => navigation.push(createIntegrationAddScreen(showError)),
  });
  const root = createRootScreen({
    openRequest,
    openSelf: () => openParticipant("owner"),
    openAgents: () => navigation.push(agentsScreen),
    openIntegrations: () => {
      navigation.push(integrationsScreen);
      void showIntegrations().catch(showError);
    },
    logout: () =>
      callbacks.confirm({
        title: "ログアウト",
        message: "この端末のログインを取り消します。もう一度使うときは、パスキーでログインします。",
        action: "ログアウト",
        onConfirm: callbacks.onLogout,
      }),
  });

  function openRequest(id: string): void {
    const entry = requests.find((r) => r.id === id);
    if (!entry) return;
    const screen = createRequestScreen(entry, codes.get(id), {
      onApprove: async () => {
        try {
          const { code } = await postJson<{ code: string }>(`/api/auth/requests/${id}/approve`, {});
          codes.set(id, code);
          haptic("confirm");
          screen.setCode(code);
          root.setRequests(requests, codes);
        } catch (e) {
          showError(e);
        }
      },
      onReject: async () => {
        try {
          await postJson(`/api/auth/requests/${id}/reject`, {});
          if (navigation.current() === screen) navigation.back();
        } catch (e) {
          showError(e);
        }
      },
    });
    requestPage = { id, screen };
    navigation.push(screen);
  }

  function openParticipant(id: string): void {
    // 所有者として書くPCのブラウザのログインは、所有者の画面に並べる。
    const screen = createParticipantScreen(profileOf(id), showError, profileOf(id).kind === "owner" ? openEnvironment : undefined);
    screen.setEnvironments(environments);
    participantPage = { id, screen };
    navigation.push(screen);
  }

  function openEnvironment(id: string): void {
    const entry = environments.find((e) => e.id === id);
    if (!entry) return;
    const screen = createEnvironmentDetailScreen(entry, {
      openParticipant: entry.kind === "browser" ? null : () => openParticipant(entry.participant_id),
      confirm: callbacks.confirm,
      onRemove: async () => {
        try {
          await call(`/api/environments/${id}`, { method: "DELETE" });
          await showEnvironments();
        } catch (e) {
          showError(e);
        }
      },
    });
    environmentPage = { id, screen };
    navigation.push(screen);
  }

  function openIntegration(id: string): void {
    const entry = integrationList.find((i) => i.id === id);
    if (!entry) return;
    const screen = createIntegrationDetailScreen(entry, {
      onError: showError,
      confirm: callbacks.confirm,
      onRemove: async () => {
        try {
          await call(`/api/integrations/${id}`, { method: "DELETE" });
          await showIntegrations();
        } catch (e) {
          showError(e);
        }
      },
    });
    integrationPage = { id, screen };
    navigation.push(screen);
  }

  async function showIntegrations(): Promise<void> {
    integrationList = await call<Integration[]>("/api/integrations");
    integrationsScreen.setList(integrationList);
    if (!integrationPage) return;
    const entry = integrationList.find((i) => i.id === integrationPage?.id);
    if (entry) integrationPage.screen.setEntry(entry);
    else {
      const { screen } = integrationPage;
      integrationPage = null;
      if (navigation.current() === screen) navigation.back();
    }
  }

  async function showRequests(): Promise<void> {
    requests = await call<LoginRequest[]>("/api/auth/requests");
    root.setRequests(requests, codes);
    agentLoginScreen.setRequests(requests);
    // 断った・使われた要求のページは、承認してコードを示している間を除いて閉じる。
    if (requestPage && !requests.some((r) => r.id === requestPage?.id) && !codes.has(requestPage.id)) {
      const { screen } = requestPage;
      requestPage = null;
      if (navigation.current() === screen) navigation.back();
    }
  }

  async function showEnvironments(): Promise<void> {
    environments = await call<Environment[]>("/api/environments");
    agentsScreen.setList(environments);
    participantPage?.screen.setEnvironments(environments);
    if (environmentPage && !environments.some((e) => e.id === environmentPage?.id)) {
      const { screen } = environmentPage;
      environmentPage = null;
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

  // APIキーの発行も参加者を増やすので、参加者が変わったら環境も読み直す。
  const stops = [
    onFrame((f) => {
      if (f.type === "requests") void Promise.all([showRequests(), showEnvironments()]).catch(showError);
      if (f.type === "integrations") void showIntegrations().catch(showError);
    }),
    onProfilesChange(() => {
      showProfiles();
      void showEnvironments().catch(showError);
    }),
  ];
  showProfiles();
  void Promise.all([showRequests(), showEnvironments()])
    .then(() => {
      if (callbacks.initialRequest) openRequest(callbacks.initialRequest);
    })
    .catch(showError);

  return {
    element: page,
    goBack: navigation.back,
    dispose: () => {
      for (const stop of stops) stop();
    },
  };
}
