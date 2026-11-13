// 規約に反した部分を通常のMarkdownとしてHTMLにする。Meplyのハーネスと同じく本文中のHTMLは通さず、安全な宛先のリンクだけを通す。
import { Marked } from "marked";

const SAFE_URL = /^(https?:|mailto:|#|attachments\/)/i;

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
