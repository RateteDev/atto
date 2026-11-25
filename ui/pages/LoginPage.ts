import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { errorText, postPublic, request } from "../client/api";
import { haptic } from "../client/haptics";
import { play } from "../client/motion";
import "./LoginPage.css";

const PENDING = "パスキーの画面で確かめてください…";

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

/**
 * ログインしていないときに、画面全体を覆って出すログイン。
 * 所有者は、アプリでもブラウザでもパスキーでログインし、まだ無ければ最初の1つを登録する。
 */
export function createLoginPage(onSignedIn: () => void): HTMLElement {
  const page = element("section", "login-page");
  page.setAttribute("aria-label", "ログイン");
  const body = element("div", "login-page-body");
  const title = element("h1", "login-page-title", "Itoguchiにログイン");
  const status = element("p", "login-page-status");
  status.setAttribute("role", "status");
  const showError = (e: unknown) => {
    status.classList.add("login-page-error");
    status.textContent = errorText(e);
    play(status, "shake");
    haptic("reject");
  };
  const showStatus = (text: string) => {
    status.classList.remove("login-page-error");
    delete status.dataset.motion;
    status.textContent = text;
  };
  body.append(title);
  page.append(body);

  const signIn = element("button", "login-page-primary pressable", "パスキーでログイン");
  signIn.type = "button";
  signIn.disabled = true;
  body.append(signIn, status);
  void request<{ registered: boolean }>("/api/auth/state").then(({ registered }) => {
    signIn.textContent = registered ? "パスキーでログイン" : "パスキーを登録";
    signIn.disabled = false;
    signIn.addEventListener("click", async () => {
      signIn.disabled = true;
      showStatus(PENDING);
      try {
        if (registered) {
          const { challenge_id, options } = await request<{ challenge_id: string; options: any }>("/api/auth/passkey/login/options", { method: "POST" });
          const response = await startAuthentication({ optionsJSON: options });
          await postPublic("/api/auth/passkey/login", { challenge_id, response });
        } else {
          const { challenge_id, options } = await request<{ challenge_id: string; options: any }>("/api/auth/passkey/register/options", { method: "POST" });
          const response = await startRegistration({ optionsJSON: options });
          await postPublic("/api/auth/passkey/register", { challenge_id, response });
        }
        onSignedIn();
      } catch (e) {
        showError(e);
        signIn.disabled = false;
      }
    });
  }, showError);
  return page;
}
