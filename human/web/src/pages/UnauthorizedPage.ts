import "./UnauthorizedPage.css";
import { inAndroidApp } from "../client/app";
import { createSettingsButton } from "../components/SettingsButton";
import { createSettingsTextField } from "../components/SettingsField";
import { createSettingsGroup } from "../components/SettingsGroup";

function createRebuildNotice(page: HTMLElement): void {
  page.setAttribute("aria-label", "キーが無効です");
  const title = document.createElement("h1");
  title.className = "unauthorized-page-title";
  title.textContent = "このアプリのキーが無効です";
  const note = document.createElement("p");
  note.className = "unauthorized-page-note";
  note.textContent = "このアプリに入っているアクセスキーを、サーバーが受け付けませんでした。新しいキーでアプリを作り直して、入れ直してください。";
  page.append(title, note);
}

function createKeyForm(page: HTMLElement, onSignedIn: () => void): void {
  page.setAttribute("aria-label", "アクセスキーを入れる");
  const title = document.createElement("h1");
  title.className = "unauthorized-page-title";
  title.textContent = "atto";
  const key = createSettingsTextField({ label: "アクセスキー", placeholder: "アクセスキー", secret: true });
  const group = createSettingsGroup({ rows: [key.element] });
  const submit = createSettingsButton("入る", async () => {
    const value = key.input.value.trim();
    if (!value) return key.input.focus();
    submit.disabled = true;
    try {
      const response = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: value }) });
      if (response.status === 429) throw new Error("間違いが続いたため、しばらく受け付けません。10分ほど待ってください。");
      if (response.status === 401) throw new Error("キーが違います。");
      if (!response.ok) throw new Error(`入れませんでした（${response.status}）。`);
      onSignedIn();
    } catch (e) {
      group.setNote(e instanceof Error ? e.message : String(e), "error");
    } finally {
      submit.disabled = false;
    }
  });
  const form = document.createElement("form");
  form.className = "unauthorized-page-form";
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit.click();
  });
  form.append(group.element, submit);
  page.append(title, form);
  key.input.focus();
}

export function createUnauthorizedPage(onSignedIn: () => void): HTMLElement {
  const page = document.createElement("section");
  page.className = "unauthorized-page";
  if (inAndroidApp) createRebuildNotice(page);
  else createKeyForm(page, onSignedIn);
  return page;
}
