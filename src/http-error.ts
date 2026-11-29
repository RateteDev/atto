/** 口が返すHTTPの状態と理由。投げると、入口が理由を `error` に入れてその状態で返す。 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
