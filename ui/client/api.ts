export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) throw new HttpError(res.status, ((await res.json().catch(() => ({}))) as { error?: string }).error ?? res.statusText);
  return res.json() as Promise<T>;
}

let unauthorized: () => void = () => {};
/** ログイン状態が切れた（401）ときに呼ぶ処理。画面はログインからやり直す。 */
export function onUnauthorized(handler: () => void): void {
  unauthorized = handler;
}

/** ログインしている前提の呼び出し。401ならログイン状態が切れたとみなす。 */
export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await request<T>(path, init);
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) unauthorized();
    throw e;
  }
}

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const postJson = <T>(path: string, body: unknown) => call<T>(path, json(body));
/** ログイン前に使う呼び出し。401をログイン切れとして扱わない。 */
export const postPublic = <T>(path: string, body: unknown) => request<T>(path, json(body));

export const errorText = (e: unknown) => (e instanceof HttpError ? `失敗しました（${e.status} ${e.message}）` : e instanceof Error ? e.message : String(e));
