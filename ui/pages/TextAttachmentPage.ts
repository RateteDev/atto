import { clockText } from "../client/format";
import { createPageHeader } from "../components/PageHeader";
import { createSettingsButton } from "../components/SettingsButton";
import { createSettingsTextArea, createSettingsTextField } from "../components/SettingsField";
import { createSettingsGroup } from "../components/SettingsGroup";
import "./TextAttachmentPage.css";

export function createTextAttachmentPage(callbacks: { onAttach: (file: File) => void; onBack: () => void }): HTMLElement {
  const page = document.createElement("section");
  page.className = "text-attachment-page";
  page.setAttribute("aria-label", "テキストを添付");
  const defaultName = `paste-${clockText(Date.now())}.txt`;
  const name = createSettingsTextField({ label: "ファイル名", placeholder: defaultName });
  name.input.value = defaultName;
  const text = createSettingsTextArea({ label: "内容", placeholder: "貼り付けるか入力する", rows: 10 });
  text.input.autocapitalize = "none";
  text.input.autocomplete = "off";
  const attach = createSettingsButton("添付する", () => {
    const fileName = name.input.value.trim();
    if (!text.input.value.trim() || !fileName) return;
    callbacks.onAttach(new File([text.input.value], fileName, { type: "text/plain" }));
  });
  function update(): void {
    attach.disabled = !text.input.value.trim() || !name.input.value.trim();
  }
  name.input.addEventListener("input", update);
  text.input.addEventListener("input", update);
  update();

  const body = document.createElement("div");
  body.className = "text-attachment-page-body";
  body.append(createSettingsGroup({ title: "ファイル名", rows: [name.element] }).element, createSettingsGroup({ title: "内容", rows: [text.element] }).element);
  const foot = document.createElement("div");
  foot.className = "text-attachment-page-foot";
  foot.append(attach);
  page.append(createPageHeader("テキストを添付", callbacks.onBack).element, body, foot);
  return page;
}
