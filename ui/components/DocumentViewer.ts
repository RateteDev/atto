import { createPageHeader } from "./PageHeader";
import "./DocumentViewer.css";

export type DocumentViewer = {
  element: HTMLDialogElement;
  /** HTMLか文字の添付を、画面いっぱいの隔離した枠で開く。 */
  open: (name: string, file: Blob) => Promise<void>;
  close: () => void;
  isOpen: () => boolean;
};

const escapeHtml = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/**
 * エージェントが添付したHTMLや文字を、アプリの中で読む画面。
 * 枠は sandbox で隔離し、allow-same-origin を与えない。添付の中のスクリプトは動くが、Itoguchiとは別の出どころとして扱われ、
 * 所有者のログイン状態でAPIを呼べない。新しいタブで開くと同じ出どころで動いてしまうため、タブでは開かない。
 */
export function createDocumentViewer(): DocumentViewer {
  const dialog = document.createElement("dialog");
  dialog.className = "document-viewer";
  const header = createPageHeader("", () => dialog.close());
  const frame = document.createElement("iframe");
  frame.className = "document-viewer-frame";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.referrerPolicy = "no-referrer";
  dialog.append(header.element, frame);
  dialog.addEventListener("close", () => frame.removeAttribute("srcdoc"));

  return {
    element: dialog,
    async open(name, file) {
      header.setTitle(name);
      dialog.setAttribute("aria-label", name);
      const text = await file.text();
      // 文字の添付は、画面と同じ配色で折り返して読めるようにする。枠の中からは画面の色の定義を読めないので、値を渡す。
      const style = getComputedStyle(document.documentElement);
      frame.srcdoc = file.type.startsWith("text/html")
        ? text
        : `<!doctype html><meta charset="utf-8"><body style="margin:0;background:${style.getPropertyValue("--color-background")};color:${style.getPropertyValue("--color-text")}"><pre style="margin:0;padding:1rem;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.6 ui-monospace,monospace">${escapeHtml(text)}</pre>`;
      dialog.showModal();
    },
    close: () => dialog.close(),
    isOpen: () => dialog.open,
  };
}
