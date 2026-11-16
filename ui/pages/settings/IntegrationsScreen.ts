import { call } from "../../client/api";
import { copyWithFeedback } from "../../article/clipboard";
import { relativeTime } from "../../client/format";
import type { Integration } from "../../client/types";
import type { ConfirmRequest } from "../../components/ConfirmDialog";
import { createIcon } from "../../components/Icon";
import { createSettingsButton } from "../../components/SettingsButton";
import { createSettingsTextField } from "../../components/SettingsField";
import { createSettingsGroup, type SettingsGroup } from "../../components/SettingsGroup";
import { createSettingsInfoRow, createSettingsRow } from "../../components/SettingsRow";
import { createScreenBody, type SettingsScreen } from "./types";

const ABOUT =
  "連携は、スレッドが作られたときと閉じられたときに外のサーバーへ知らせ、そのサーバーから受け取り用のURLでスレッドへ1行の知らせを受け取ります。";
const HOOK_NOTE = "連携のサーバーは、このURLへ thread と text を送って知らせを投稿します。";
const SHOWN_ONCE = "この画面を離れると、二度と表示できません。";

const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** 最後に送った結果の短い言い方。送り直さないので、届かなかったことはここで気づく。 */
function lastText(i: Integration): string {
  if (i.last_sent_at === null) return "まだ送っていません";
  return `${relativeTime(i.last_sent_at)}に${i.last_result === "delivered" ? "届いた" : "届かなかった"}`;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** 発行した受け取り用のURLを示す。場はハッシュしか持たないので、示せるのはこの画面にいる間だけである。 */
function showHookUrl(group: SettingsGroup, url: string): void {
  const field = createSettingsTextField({ label: "受け取り用のURL", placeholder: "" });
  field.input.value = url;
  field.input.readOnly = true;
  const copy = createSettingsRow({ kind: "action", label: "コピー" }, () => void copyWithFeedback(url, copy.element));
  copy.element.prepend(createIcon("copy"));
  group.setRows([field.element, copy.element]);
  group.setNote(`${HOOK_NOTE}${SHOWN_ONCE}`);
  group.element.hidden = false;
}

export type IntegrationsScreen = SettingsScreen & {
  setList: (list: readonly Integration[]) => void;
};

export function createIntegrationsScreen(callbacks: { open: (id: string) => void; add: () => void }): IntegrationsScreen {
  const group = createSettingsGroup({});
  group.setNote("読み込んでいます…");
  const about = createSettingsGroup({ note: ABOUT });
  return {
    title: "連携",
    element: createScreenBody(group.element, createSettingsButton("連携を追加", callbacks.add), about.element),
    setList(list) {
      group.setRows(
        list.map(
          (i) => createSettingsRow({ kind: "navigate", label: i.name, description: `${hostOf(i.url)}・${lastText(i)}` }, () => callbacks.open(i.id)).element,
        ),
      );
      group.setNote(list.length === 0 ? "連携はありません。" : "");
    },
  };
}

function nameAndUrlFields(initial?: Integration) {
  const name = createSettingsTextField({ label: "名前", placeholder: "名前（例: hako）" });
  name.input.maxLength = 40;
  const url = createSettingsTextField({ label: "知らせる先のURL", placeholder: "知らせる先のURL（https://…）" });
  url.input.inputMode = "url";
  if (initial) {
    name.input.value = initial.name;
    url.input.value = initial.url;
  }
  return { name, url };
}

const FORM_NOTE = "名前は、スレッドへの知らせの送り主として出ます。知らせる先のURLは、連携のサーバーで推測できない長さにしたものを入れます。";

export function createIntegrationAddScreen(onError: (e: unknown) => void): SettingsScreen {
  const { name, url } = nameAndUrlFields();
  const form = createSettingsGroup({ rows: [name.element, url.element], note: FORM_NOTE });
  const issued = createSettingsGroup({ title: "受け取り用のURL" });
  issued.element.hidden = true;
  const add = createSettingsButton("追加", async () => {
    if (!name.input.value.trim()) return name.input.focus();
    if (!url.input.value.trim()) return url.input.focus();
    add.disabled = true;
    try {
      const r = await call<{ hook_url: string }>("/api/integrations", jsonInit("POST", { name: name.input.value, url: url.input.value }));
      showHookUrl(issued, r.hook_url);
      name.input.value = "";
      url.input.value = "";
    } catch (e) {
      onError(e);
    } finally {
      add.disabled = false;
    }
  });
  return { title: "連携を追加", element: createScreenBody(form.element, add, issued.element) };
}

export type IntegrationDetailScreen = SettingsScreen & {
  /** 一覧を読み直したら、最後の送信の結果を示し直す。 */
  setEntry: (entry: Integration) => void;
};

/** 連携1つのページ。名前と知らせる先の変更、受け取り用のURLの作り直し、試しの送信、削除を置く。 */
export function createIntegrationDetailScreen(
  entry: Integration,
  callbacks: { onError: (e: unknown) => void; confirm: (request: ConfirmRequest) => void; onRemove: () => void },
): IntegrationDetailScreen {
  const { name, url } = nameAndUrlFields(entry);
  const form = createSettingsGroup({ rows: [name.element, url.element], note: FORM_NOTE });
  const save = createSettingsButton("保存", async () => {
    save.disabled = true;
    try {
      await call(`/api/integrations/${entry.id}`, jsonInit("PATCH", { name: name.input.value, url: url.input.value }));
      form.setNote("保存しました。");
    } catch (e) {
      callbacks.onError(e);
    } finally {
      save.disabled = false;
    }
  });

  const hook = createSettingsGroup({ title: "受け取り用のURL", note: `${HOOK_NOTE}作り直すと、前のURLはすぐに使えなくなります。` });
  const issued = createSettingsGroup({});
  issued.element.hidden = true;
  const rotate = async () => {
    try {
      const r = await call<{ hook_url: string }>(`/api/integrations/${entry.id}/rotate`, { method: "POST" });
      showHookUrl(issued, r.hook_url);
    } catch (e) {
      callbacks.onError(e);
    }
  };
  hook.setRows([
    createSettingsRow({ kind: "action", label: "作り直す" }, () =>
      callbacks.confirm({
        title: "受け取り用のURLを作り直す",
        message: "今のURLはすぐに使えなくなります。連携のサーバーの設定を、新しいURLに入れ替えてください。",
        action: "作り直す",
        onConfirm: () => void rotate(),
      }),
    ).element,
  ]);

  const result = createSettingsInfoRow({ label: "結果", value: lastText(entry) });
  const sent = createSettingsGroup({ title: "最後の送信" });
  const showResult = (e: Integration) => {
    result.setValue(lastText(e));
    sent.setNote(e.last_detail ?? "");
  };
  const test = createSettingsRow({ kind: "action", label: "試しに送る" }, async () => {
    try {
      await call(`/api/integrations/${entry.id}/test`, { method: "POST" });
    } catch (e) {
      callbacks.onError(e);
    }
  });
  sent.setRows([result.element, test.element]);
  showResult(entry);

  const remove = createSettingsGroup({
    rows: [
      createSettingsRow({ kind: "danger", label: "連携を削除" }, () =>
        callbacks.confirm({
          title: `「${entry.name}」を削除`,
          message: "スレッドの出来事を知らせなくなり、受け取り用のURLも使えなくなります。これまでの知らせはスレッドに残ります。",
          action: "削除",
          onConfirm: callbacks.onRemove,
        }),
      ).element,
    ],
  });
  return {
    title: entry.name,
    element: createScreenBody(form.element, save, hook.element, issued.element, sent.element, remove.element),
    setEntry: showResult,
  };
}
