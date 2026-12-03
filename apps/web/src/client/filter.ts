import { dateText } from "./format";
import { awaitsReply } from "./overview";
import type { ThreadSummary } from "./types";

export type Period = "day" | "week" | "month" | "all";

/**
 * 一覧の絞り込みの条件。同じ種類の中で複数選んだときはどれかに当たるもの、種類をまたぐとすべてに当たるものを残す。
 * 端末には残さず、画面を開いている間だけ覚える。
 */
export type ThreadFilter = { waiting: boolean; participants: string[]; tags: string[]; period: Period };

export const NO_FILTER: ThreadFilter = { waiting: false, participants: [], tags: [], period: "all" };

export const PERIODS: readonly Period[] = ["day", "week", "month", "all"];
export const PERIOD_LABEL: Record<Period, string> = { day: "今日", week: "1週間以内", month: "1か月以内", all: "すべて" };

const DAY = 24 * 60 * 60 * 1000;

function within(period: Period, updated: number, now: number): boolean {
  if (period === "all") return true;
  if (period === "day") return dateText(updated) === dateText(now);
  return updated > now - (period === "week" ? 7 : 30) * DAY;
}

export const isFiltering = (f: ThreadFilter) => f.waiting || f.participants.length > 0 || f.tags.length > 0 || f.period !== "all";

export function matchesFilter(thread: ThreadSummary, f: ThreadFilter, me: string, now = Date.now()): boolean {
  if (f.waiting && !awaitsReply(thread, me)) return false;
  if (f.participants.length > 0 && !f.participants.some((id) => thread.authors.includes(id))) return false;
  if (f.tags.length > 0 && !f.tags.some((tag) => thread.tags.includes(tag))) return false;
  return within(f.period, thread.updated_at, now);
}
