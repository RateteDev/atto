import { iconAttachmentId } from "@itoguchi/shared/thread-icon";
import { attachmentUrl } from "../client/attachments";
import { toneOf } from "../client/profiles";
import "./ThreadIcon.css";

export function createThreadIcon(threadId: string, icon: string): HTMLElement {
  const el = document.createElement("span");
  el.className = "thread-icon";
  el.dataset.tone = String(toneOf(threadId));
  el.setAttribute("aria-hidden", "true");
  const attachment = iconAttachmentId(icon);
  el.dataset.kind = attachment ? "image" : /\p{Extended_Pictographic}/u.test(icon) ? "emoji" : "letter";
  if (attachment) {
    const img = document.createElement("img");
    img.alt = "";
    el.append(img);
    void attachmentUrl(attachment)
      .then((url) => (img.src = url))
      .catch((error) => console.warn("thread icon failed", attachment, error));
  } else el.textContent = icon;
  return el;
}
