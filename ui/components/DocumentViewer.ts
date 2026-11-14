import DOMPurify from "dompurify";
import { Marked } from "marked";
import { renderMarkdownBody } from "../article/body";
import { attachmentBlob, downloadAttachment, type FileKind } from "../client/attachments";
import { createPageHeader } from "./PageHeader";
import "./DocumentViewer.css";

export type DocumentViewer = {
  element: HTMLDialogElement;
  /** HTMLと文字の添付を、画面いっぱいに開く。 */
  open: (attachment: { id: string; name: string; kind: FileKind }) => Promise<void>;
  close: () => void;
  isOpen: () => boolean;
};

// 添付のMarkdownは文書なので、投稿と違って改行をそのまま改行にしない。
const markdown = new Marked({ gfm: true });

/**
 * エージェントが添付したHTMLや文字を、アプリの中で読む画面。右上のボタンで端末へ保存できる。
 * HTMLは sandbox の枠で開き、allow-same-origin を与えない。添付の中のスクリプトは動くが、Itoguchiとは別の出どころとして扱われ、
 * 所有者のログイン状態でAPIを呼べない。新しいタブで開くと同じ出どころで動いてしまうため、タブでは開かない。
 * Markdownは投稿と同じ消毒をして描き、そのほかの文字は文字のまま置く。どちらもスクリプトは動かない。
 */
export function createDocumentViewer(): DocumentViewer {
  const dialog = document.createElement("dialog");
  dialog.className = "document-viewer";
  const header = createPageHeader("", () => dialog.close(), { icon: "download", label: "保存" });
  const frame = document.createElement("iframe");
  frame.className = "document-viewer-frame";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.referrerPolicy = "no-referrer";
  const scroll = document.createElement("div");
  scroll.className = "document-viewer-scroll";
  dialog.append(header.element, frame, scroll);
  dialog.addEventListener("close", () => {
    frame.removeAttribute("srcdoc");
    scroll.replaceChildren();
  });

  return {
    element: dialog,
    async open({ id, name, kind }) {
      header.setTitle(name);
      header.setAction(() => downloadAttachment(id));
      dialog.setAttribute("aria-label", name);
      dialog.dataset.kind = kind;
      const text = await (await attachmentBlob(id)).text();
      if (kind === "html") frame.srcdoc = text;
      else if (kind === "markdown") {
        const body = renderMarkdownBody(DOMPurify.sanitize(markdown.parse(text) as string, { FORBID_ATTR: ["style"] }));
        for (const input of body.querySelectorAll("input")) {
          input.type = "checkbox";
          input.disabled = true;
        }
        for (const a of body.querySelectorAll<HTMLAnchorElement>("a[href^='http']")) {
          a.target = "_blank";
          a.rel = "noopener noreferrer";
        }
        scroll.replaceChildren(body);
      } else {
        const pre = document.createElement("pre");
        pre.className = "document-viewer-text";
        pre.textContent = text;
        scroll.replaceChildren(pre);
      }
      scroll.scrollTop = 0;
      dialog.showModal();
    },
    close: () => dialog.close(),
    isOpen: () => dialog.open,
  };
}
