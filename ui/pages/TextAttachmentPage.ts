import { clockText } from "../client/format";
import { createPageHeader } from "../components/PageHeader";
import { createSettingsButton } from "../components/SettingsButton";
import { createSettingsTextArea } from "../components/SettingsField";
import { createSettingsGroup } from "../components/SettingsGroup";
import "./TextAttachmentPage.css";

export function createTextAttachmentPage(callbacks: { onAttach: (file: File) => void; onBack: () => void }): HTMLElement {
  const page = document.createElement("section");
  page.className = "text-attachment-page";
  page.setAttribute("aria-label", "テキスト添付");
  const text = createSettingsTextArea({ label: "内容", placeholder: "貼り付けるか入力する", rows: 10 });
  text.input.autocapitalize = "none";
  text.input.autocomplete = "off";
  const attach = createSettingsButton("添付する", () => {
    if (!text.input.value.trim()) return;
    callbacks.onAttach(new File([text.input.value], `paste-${clockText(Date.now())}.txt`, { type: "text/plain" }));
  });
  function update(): void {
    attach.disabled = !text.input.value.trim();
  }
  text.input.addEventListener("input", update);
  update();

  const body = document.createElement("div");
  body.className = "text-attachment-page-body";
  body.append(createSettingsGroup({ rows: [text.element] }).element);
  const foot = document.createElement("div");
  foot.className = "text-attachment-page-foot";
  foot.append(attach);
  page.append(createPageHeader("テキスト添付", callbacks.onBack).element, body, foot);
  return page;
}
