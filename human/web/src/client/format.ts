import { zonedParts } from "@atto/shared/time";

let timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;

/** 年月日。月と日を0で埋め、どの行でも同じ幅にして並べたときの見える長さをそろえる。 */
export function dateText(ms: number): string {
  const p = zonedParts(ms, timeZone);
  return `${p.year}/${p.month}/${p.day}`;
}

export const clockText = (ms: number) => {
  const p = zonedParts(ms, timeZone);
  return `${p.hour}${p.minute}`;
};

/** 時刻まで含めた日時。相対の書き方では隠れる正確な日時を、PCで時刻に重ねたときに見せる。 */
export const dateTimeText = (ms: number) => {
  const p = zonedParts(ms, timeZone);
  return `${dateText(ms)} ${Number(p.hour)}:${p.minute}`;
};

/**
 * 画面の時刻はこの書き方にそろえる。24時間未満はどれくらい前か、それより前は年月日で示す。
 * 一覧とスレッドで書き方が違うと、同じ投稿の時刻を読み替えることになるため、1つにする。
 */
export function relativeTime(ms: number, now = Date.now()): string {
  const minutes = Math.floor((now - ms) / 60_000);
  if (minutes < 1) return "たった今";
  if (minutes < 60) return `${minutes}分前`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}時間前`;
  return dateText(ms);
}

/**
 * 相対の時刻を書いた要素。「たった今」や「12分前」は時間が経つと古くなるので、画面にあるものを1分ごとに書き直す。
 */
export function createRelativeTime(ms: number, className = ""): HTMLTimeElement {
  const time = document.createElement("time");
  if (className) time.className = className;
  time.dateTime = new Date(ms).toISOString();
  time.title = dateTimeText(ms);
  time.dataset.relative = String(ms);
  time.textContent = relativeTime(ms);
  return time;
}

function refreshTimes(): void {
  const now = Date.now();
  for (const time of document.querySelectorAll<HTMLTimeElement>("time[data-relative]")) {
    const ms = Number(time.dataset.relative);
    const text = relativeTime(ms, now);
    if (time.textContent !== text) time.textContent = text;
    time.title = dateTimeText(ms);
  }
}

export const currentTimeZone = () => timeZone;

export function setTimeZone(next: string): void {
  if (next === timeZone) return;
  timeZone = next;
  refreshTimes();
}

setInterval(refreshTimes, 60_000);
