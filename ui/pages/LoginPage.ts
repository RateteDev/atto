import { errorText, postPublic } from "../client/api";
import { haptic } from "../client/haptics";
import { play } from "../client/motion";
import "./LoginPage.css";

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

/**
 * ログインしていないときに、画面全体を覆って出すログイン。
 * 所有者のアクセスキーを入れると、サーバーが確かめてCookieに置く。
 */
export function createLoginPage(onSignedIn: () => void): HTMLElement {
  const page = element("section", "login-page");
  page.setAttribute("aria-label", "ログイン");
  const body = element("div", "login-page-body");
  const title = element("h1", "login-page-title", "Itoguchiにログイン");
  const status = element("p", "login-page-status");
  status.setAttribute("role", "status");

  const form = element("form", "login-page-invite");
  const label = element("label", "login-page-label", "アクセスキー");
  label.htmlFor = "login-page-key";
  const key = element("input", "login-page-input");
  key.id = "login-page-key";
  key.type = "password";
  key.autocomplete = "current-password";
  key.required = true;
  const submit = element("button", "login-page-primary pressable", "ログイン");
  submit.type = "submit";
  form.append(label, key, submit);

  body.append(title, form, status);
  page.append(body);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    submit.disabled = true;
    status.classList.remove("login-page-error");
    status.textContent = "";
    try {
      await postPublic("/api/auth/login", { key: key.value });
      onSignedIn();
    } catch (err) {
      status.classList.add("login-page-error");
      status.textContent = errorText(err);
      play(status, "shake");
      haptic("reject");
      submit.disabled = false;
    }
  });
  return page;
}
