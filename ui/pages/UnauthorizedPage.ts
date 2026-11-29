import "./UnauthorizedPage.css";

/**
 * アプリに焼き込まれたアクセスキー（またはブラウザのCookie）をサーバーが受け付けなかったときに、画面全体へ出す案内。
 * キーはビルドのときに決まり、画面からは入れ直せないので、入力欄は置かない。
 */
export function createUnauthorizedPage(): HTMLElement {
  const page = document.createElement("section");
  page.className = "unauthorized-page";
  page.setAttribute("aria-label", "キーが無効です");
  const title = document.createElement("h1");
  title.className = "unauthorized-page-title";
  title.textContent = "このアプリのキーが無効です";
  const note = document.createElement("p");
  note.className = "unauthorized-page-note";
  note.textContent = "このアプリに入っているアクセスキーを、サーバーが受け付けませんでした。新しいキーでアプリを作り直して、入れ直してください。";
  page.append(title, note);
  return page;
}
