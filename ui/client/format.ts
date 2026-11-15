const pad = (n: number) => String(n).padStart(2, "0");

/** 年月日。月と日を0で埋め、どの行でも同じ幅にして並べたときの見える長さをそろえる。 */
export function dateText(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

/** 時刻まで含めた日時。相対の書き方では隠れる正確な日時を、PCで時刻に重ねたときに見せる。 */
export const dateTimeText = (ms: number) => `${dateText(ms)} ${new Date(ms).getHours()}:${pad(new Date(ms).getMinutes())}`;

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

setInterval(() => {
  const now = Date.now();
  for (const time of document.querySelectorAll<HTMLTimeElement>("time[data-relative]")) {
    const text = relativeTime(Number(time.dataset.relative), now);
    if (time.textContent !== text) time.textContent = text;
  }
}, 60_000);
