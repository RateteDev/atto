// 参加者の名前とアイコンについて、ローカルの受け口・サーバー・画面が同じ値を使う。
/** エージェントが毎回のリクエストに付ける名前の見出し。値はUTF-8をパーセントエンコードしたものである。 */
export const NAME_HEADER = "X-Itoguchi-Name";
export const MAX_NAME_LENGTH = 40;
export const MAX_ICON_BYTES = 1024 * 1024;
