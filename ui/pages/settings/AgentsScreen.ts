import { copyWithFeedback } from "../../article/clipboard";
import { dateText, relativeTime } from "../../client/format";
import type { Environment, LoginRequest } from "../../client/types";
import { createIcon } from "../../components/Icon";
import { createSettingsTextField } from "../../components/SettingsField";
import { createSettingsGroup } from "../../components/SettingsGroup";
import { createSettingsRow } from "../../components/SettingsRow";
import { createScreenBody, STALE_NOTE, type SettingsScreen } from "./types";

/** 接続済みの行に添える、繋いだ手段。追加の手段の呼び方にそろえる。 */
const METHOD_LABEL = { agent: "ログイン", api_key: "APIキー" } as const;

export type AgentsScreen = SettingsScreen & {
  /** ログインしている環境。所有者として書くブラウザは「自分」の画面に出すので、ここには並べない。 */
  setList: (list: readonly Environment[]) => void;
};

/** エージェントの画面。上に追加の手段を、下に接続済みのエージェントを並べる。 */
export function createAgentsScreen(callbacks: {
  openApiKey: () => void;
  openLogin: () => void;
  open: (id: string) => void;
}): AgentsScreen {
  const add = createSettingsGroup({
    title: "追加",
    rows: [
      createSettingsRow({ kind: "navigate", label: "APIキーで追加", description: "使い捨てのコンテナで動かすとき" }, callbacks.openApiKey).element,
      createSettingsRow({ kind: "navigate", label: "ログインで追加", description: "手元のPCで動かすとき" }, callbacks.openLogin).element,
    ],
  });
  const connected = createSettingsGroup({ title: "接続済み" });
  connected.setNote("読み込んでいます…");
  return {
    title: "エージェント",
    element: createScreenBody(add.element, connected.element),
    setList(list) {
      const agents = list.filter((e) => e.kind !== "browser");
      connected.setRows(
        agents.map(
          (e) =>
            createSettingsRow(
              {
                kind: "navigate",
                label: e.name,
                // 補助は1行に収まる長さにする。使われていない接続は日付の代わりにそのことを示し、日付は押した先のページで示す。
                description: `${METHOD_LABEL[e.kind as keyof typeof METHOD_LABEL]}・${e.stale ? STALE_NOTE : `最終利用 ${dateText(e.last_used_at)}`}`,
              },
              () => callbacks.open(e.id),
            ).element,
        ),
      );
      connected.setNote(agents.length === 0 ? "接続しているエージェントはありません。" : "");
    },
  };
}

const LOGIN_COMMAND = "bun run login <名前>";

export type AgentLoginScreen = SettingsScreen & {
  setRequests: (requests: readonly LoginRequest[]) => void;
};

/**
 * ログインでの追加。エージェントの側でコマンドを実行すると、ここに承認待ちが出る。
 * 承認して出たコードをエージェントの側に入れると、接続済みに並ぶ。
 */
export function createAgentLoginScreen(openRequest: (id: string) => void): AgentLoginScreen {
  const command = createSettingsTextField({ label: "ログインのコマンド", placeholder: "" });
  command.input.readOnly = true;
  command.input.value = LOGIN_COMMAND;
  const copy = createSettingsRow({ kind: "action", label: "コピー" }, () => void copyWithFeedback(LOGIN_COMMAND, copy.element));
  copy.element.prepend(createIcon("copy"));
  const run = createSettingsGroup({
    title: "エージェントを動かすPCで実行",
    rows: [command.element, copy.element],
    note: "実行すると、下に承認待ちが出ます。",
  });
  const waiting = createSettingsGroup({ title: "承認待ち" });
  return {
    title: "ログインで追加",
    element: createScreenBody(run.element, waiting.element),
    setRequests(requests) {
      const agents = requests.filter((r) => r.kind === "agent");
      waiting.setRows(
        agents.map(
          (r) =>
            createSettingsRow(
              { kind: "navigate", label: r.name, description: relativeTime(r.created_at), value: r.approved ? "承認済み" : "承認待ち" },
              () => openRequest(r.id),
            ).element,
        ),
      );
      waiting.setNote(agents.length === 0 ? "まだ届いていません。" : "");
    },
  };
}
