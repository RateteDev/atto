import pino from "pino";

/** サーバーのログ。構造化したJSONで標準出力へ出す。読みやすく整えるときは `pino-pretty` へ渡す。 */
export const log = pino({ level: process.env.LOG_LEVEL?.trim() || "info" });
