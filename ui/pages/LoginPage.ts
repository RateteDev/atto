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
 * アプリでは所有者のパスキーでログインし、まだ無ければ最初の1つを登録する。
 * アプリ以外のブラウザは環境としてログインを要求し、アプリで承認すると出るコードを入れる。
 */
export function createLoginPage(inApp: boolean, onSignedIn: () => void): HTMLElement {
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

  if (inApp) {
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

  const ask = element("form", "login-page-invite");
  const nameLabel = element("label", "login-page-label", "この端末の名前");
  nameLabel.htmlFor = "login-page-name";
  const name = element("input", "login-page-input");
  name.id = "login-page-name";
  name.value = "PCのブラウザ";
  name.maxLength = 40;
  name.autocomplete = "off";
  const requestButton = element("button", "login-page-primary pressable", "ログインを要求");
  requestButton.type = "submit";
  ask.append(nameLabel, name, requestButton);

  const enter = element("form", "login-page-invite");
  enter.hidden = true;
  const codeLabel = element("label", "login-page-label", "アプリで承認すると出る6桁のコード");
  codeLabel.htmlFor = "login-page-code";
  const code = element("input", "login-page-input");
  code.id = "login-page-code";
  code.placeholder = "コード";
  code.inputMode = "numeric";
  code.autocomplete = "one-time-code";
  code.maxLength = 6;
  const redeem = element("button", "login-page-primary pressable", "ログイン");
  redeem.type = "submit";
  enter.append(codeLabel, code, redeem);

  const note = element("p", "login-page-note", "アプリのサイドバーのプロフィールから設定を開き、この端末の要求を承認してください。");
  note.hidden = true;
  body.append(ask, enter, note, status);

  let requestId = "";
  ask.addEventListener("submit", async (e) => {
    e.preventDefault();
    showStatus("");
    try {
      requestId = (await postPublic<{ id: string }>("/api/auth/requests", { kind: "browser", name: name.value })).id;
      ask.hidden = true;
      enter.hidden = false;
      note.hidden = false;
      code.focus();
    } catch (err) {
      showError(err);
    }
  });
  enter.addEventListener("submit", async (e) => {
    e.preventDefault();
    showStatus("");
    try {
      await postPublic(`/api/auth/requests/${requestId}/redeem`, { code: code.value });
      onSignedIn();
    } catch (err) {
      showError(err);
    }
  });
  return page;
}
