import { relativeTime } from "../../client/format";
import type { LoginRequest } from "../../client/types";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsRow, type SettingsRow } from "../../components/SettingsRow";
import { createScreenBody, KIND_LABEL, type SettingsScreen } from "./types";

export type RootScreen = SettingsScreen & {
  setRequests: (requests: readonly LoginRequest[], codes: ReadonlyMap<string, string>) => void;
  setSelfName: (name: string) => void;
};

/**
 * 設定の一覧。Meplyの設定と同じく、見出し付きのグループに行を並べ、押すと下位ページへ進む。
 * 通知を持たないので、環境のログインの要求は一覧のいちばん上に出す。
 */
export function createRootScreen(callbacks: {
  openRequest: (id: string) => void;
  openSelf: () => void;
  openEnvironments: () => void;
  openApiKey: () => void;
  openIntegrations: () => void;
  logout: () => void;
}): RootScreen {
  const row = (icon: Parameters<typeof createSettingsRow>[0]["icon"], label: string, onSelect: () => void): SettingsRow =>
    createSettingsRow({ kind: "navigate", icon, label }, onSelect);
  const requests = createSettingsGroup({ title: "ログインの承認待ち" });
  const self = row("user", "自分", callbacks.openSelf);
  const groups = [
    requests,
    createSettingsGroup({
      rows: [self.element, row("plugin", "環境", callbacks.openEnvironments).element, row("key", "APIキーを発行", callbacks.openApiKey).element, row("web", "連携", callbacks.openIntegrations).element],
    }),
    createSettingsGroup({
      rows: [createSettingsRow({ kind: "danger", icon: "logout", label: "ログアウト" }, callbacks.logout).element],
    }),
  ];
  return {
    title: "設定",
    element: createScreenBody(...groups.map((group) => group.element)),
    setRequests(list, codes) {
      requests.setRows(
        list.map(
          (r) =>
            createSettingsRow(
              {
                kind: "navigate",
                label: r.name,
                description: `${KIND_LABEL[r.kind]}・${relativeTime(r.created_at)}`,
                value: codes.has(r.id) || r.approved ? "承認済み" : "承認待ち",
              },
              () => callbacks.openRequest(r.id),
            ).element,
        ),
      );
      // 見出しだけが残らないよう、要求が無ければグループごと隠す。
      requests.element.hidden = list.length === 0;
    },
    setSelfName: self.setValue,
  };
}
