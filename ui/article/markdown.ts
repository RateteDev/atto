// 規約に反した部分を通常のMarkdownとしてHTMLにする。Meplyのハーネスと同じく本文中のHTMLは通さず、安全な宛先のリンクだけを通す。
import { Marked } from "marked";

// attachment:<ID> は、以前のサーバーが添付の書き方として返していた形で、その頃の投稿に残っている。投稿は直せないので通す。
const SAFE_URL = /^(https?:|mailto:|#|attachments\/|attachment:)/i;

const marked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html: () => "",
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      if (!SAFE_URL.test(href)) return text;
      const escaped = href.replace(/"/g, "&quot;");
      return `<a href="${escaped}"${title ? ` title="${title.replace(/"/g, "&quot;")}"` : ""}>${text}</a>`;
    },
    // 添付の画像は src に置くと、画面が受け取った時点で鍵なしで読みに行って失敗する。印に移し、画面が鍵付きで読んでから映す。
    image({ href, text }) {
      const alt = text.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`);
      const escaped = href.replace(/"/g, "&quot;");
      if (/^(attachments\/|attachment:)/i.test(href)) return `<img data-attachment-src="${escaped}" alt="${alt}">`;
      return SAFE_URL.test(href) ? `<img src="${escaped}" alt="${alt}">` : alt;
    },
  },
});

export function markdownToHtml(source: string): string {
  return marked.parse(source, { async: false }) as string;
}

/** 添付を本文へ埋め込む書き方。画像と動画はyomiloの指示、ほかはリンクにする。 */
export function embedMarkdown(id: string, name: string, mime: string): string {
  const path = `attachments/${id}/${encodeURIComponent(name)}`;
  const alt = name.replace(/["{}\n]/g, " ");
  if (mime.startsWith("image/")) return `::image{src="${path}" alt="${alt}" zoom}`;
  if (mime.startsWith("video/")) return `::video{src="${path}"}`;
  return `[${name.replace(/[[\]]/g, "")}](${path})`;
}
