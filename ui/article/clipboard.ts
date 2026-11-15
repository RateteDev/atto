import { haptic } from "../client/haptics";
import { createIcon } from "../components/Icon";

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const area = document.createElement("textarea");
    try {
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      return document.execCommand("copy");
    } catch {
      // 失敗は例外にせず、呼び出し側の失敗表示へ流す。
      return false;
    } finally {
      area.remove();
    }
  }
}

/** コピーの結果を押した場所に示す時間。成功のチェックも失敗の表示も同じ長さで戻す。 */
const COPY_FEEDBACK_MILLISECONDS = 1500;
const FAILED_LABEL = "コピーできませんでした";

type Feedback = { restore: () => void; timer: number };
const active = new WeakMap<HTMLElement, Feedback>();
/** 押した場所ごとの最新の操作の番号。連打で結果の届く順が入れ替わっても、古い結果で新しい表示を上書きしない。 */
const latest = new WeakMap<HTMLElement, number>();

/**
 * 本文やURLをコピーし、結果を押した場所のアイコンで示す。成功はチェック、失敗は警告とその説明で、成功を装わない。
 * 通知は出さず、コピーした内容は結果にも記録にも載せない。
 * 表示の途中で押し直されたら、先の表示を戻して新しい結果を示す。
 */
export async function copyWithFeedback(
  value: string,
  host: HTMLElement,
): Promise<boolean> {
  const ticket = (latest.get(host) ?? 0) + 1;
  latest.set(host, ticket);
  const copied = await copyText(value);
  haptic(copied ? "confirm" : "reject");
  if (latest.get(host) !== ticket) return copied;
  const previous = active.get(host);
  if (previous) {
    clearTimeout(previous.timer);
    previous.restore();
  }
  const icon = host.querySelector(":scope > svg");
  if (!icon) return copied;
  const originalLabel = host.getAttribute("aria-label");
  const originalTitle = host.title;
  host.dataset.copy = copied ? "copied" : "failed";
  icon.replaceWith(createIcon(copied ? "check" : "warning"));
  if (!copied) {
    if (originalLabel !== null) host.setAttribute("aria-label", FAILED_LABEL);
    if (originalTitle) host.title = FAILED_LABEL;
  }
  const restore = () => {
    active.delete(host);
    delete host.dataset.copy;
    host.querySelector(":scope > svg")?.replaceWith(icon);
    if (originalLabel !== null) host.setAttribute("aria-label", originalLabel);
    if (originalTitle) host.title = originalTitle;
  };
  const timer = window.setTimeout(restore, COPY_FEEDBACK_MILLISECONDS);
  active.set(host, { restore, timer });
  return copied;
}
