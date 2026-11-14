import { mentionPattern, onProfilesChange } from "../client/profiles";
import { type Attachment, createAttachmentTray } from "./AttachmentTray";
import { createAutoGrowingTextarea } from "./AutoGrowingTextarea";
import type { IconName } from "./Icon";
import { createIconButton } from "./IconButton";
import { createMentionSuggestions } from "./MentionSuggestions";
import "./Composer.css";

/** 書きかけの文と、まだ送っていない添付。 */
export type Draft = { text: string; files: { attachment: Attachment; file: File }[] };

export type Composer = {
  element: HTMLElement;
  setPlaceholder: (text: string) => void;
  /** 別のスレッドへ移るとき、書きかけを取り出して入力欄を空にする。 */
  takeDraft: () => Draft;
  restoreDraft: (draft: Draft) => void;
};

/**
 * 添付の入口。カメラ・ギャラリー・ファイルは、選ぶ画面を1回で開けるように＋の右に並べる。
 * どの画面を開くかは accept と capture で端末に伝え、Androidのアプリはそれを見て撮影・写真の選択・ファイルの選択を開き分ける。
 */
const PICKERS: { icon: IconName; label: string; className: string; accept?: string; capture?: boolean; multiple: boolean }[] = [
  { icon: "plus", label: "ファイルを添付", className: "composer-add", multiple: true },
  { icon: "camera", label: "写真を撮って添付", className: "composer-camera", accept: "image/*", capture: true, multiple: false },
  { icon: "photo", label: "写真や動画を添付", className: "composer-gallery", accept: "image/*,video/*", multiple: true },
  { icon: "fileGeneric", label: "ファイルを選んで添付", className: "composer-file", accept: "*/*", multiple: true },
];

/**
 * Meplyと同じ位置に＋と送信を置いた入力欄。入力か添付があるときだけ送信が押せる。
 * 選んだファイルや貼り付けた画像は、送るまで入力欄の上に並べる。
 * 送信が失敗したら、書いた文と添付を残して送り直せるようにする。
 * @を打つと、呼びかける相手の候補を同じ上の段に並べる。recentAuthorsは、開いているスレッドで最近書いた参加者のID。
 */
export function createComposer(onSend: (text: string, files: File[]) => Promise<void>, recentAuthors: () => string[]): Composer {
  const composer = document.createElement("section");
  composer.className = "composer";
  composer.dataset.expanded = "false";
  composer.setAttribute("aria-label", "投稿の入力");
  let sending = false;
  let textExpanded = false;
  let nextId = 0;
  let files: Draft["files"] = [];

  const submit = createIconButton("send", "送信", "composer-button composer-submit");
  const input = createAutoGrowingTextarea(updateSubmit, (expanded) => {
    textExpanded = expanded;
    updateLayout();
  });
  const tray = createAttachmentTray((id) => {
    const removed = files.find((item) => item.attachment.id === id);
    if (typeof removed?.attachment.previewUrl === "string") URL.revokeObjectURL(removed.attachment.previewUrl);
    files = files.filter((item) => item !== removed);
    syncFiles();
  });
  const mentions = createMentionSuggestions(input.element, recentAuthors, updateLayout);
  // 候補と添付の列は、文字の欄の上の同じ段に積む。
  const top = document.createElement("div");
  top.className = "composer-top";
  top.append(mentions.element, tray.element);

  /**
   * 文字の欄は一部の文字だけに色を付けられないので、欄の文字を透明にし、裏に同じ文字を並べた層で@呼びかけに色を付ける。
   * カーソルと選択は文字の欄のものがそのまま見える。
   */
  const highlight = document.createElement("div");
  highlight.className = "composer-highlight";
  highlight.setAttribute("aria-hidden", "true");
  const field = document.createElement("div");
  field.className = "composer-field";
  field.append(highlight, input.element);

  function renderHighlight(): void {
    const text = input.element.value;
    const pattern = mentionPattern();
    const parts: (string | Node)[] = [];
    let last = 0;
    if (pattern) {
      for (const m of text.matchAll(pattern)) {
        parts.push(text.slice(last, m.index));
        const mention = document.createElement("span");
        mention.className = "composer-mention";
        mention.textContent = m[0];
        parts.push(mention);
        last = m.index + m[0].length;
      }
    }
    // 末尾の改行は、後ろに文字が無いと行として描かれず、文字の欄と行の数がずれる。
    parts.push(`${text.slice(last)} `);
    highlight.replaceChildren(...parts);
    highlight.scrollTop = input.element.scrollTop;
  }
  input.element.addEventListener("scroll", () => (highlight.scrollTop = input.element.scrollTop), { passive: true });
  onProfilesChange(renderHighlight);

  /** 上の段に候補か添付の列を持つ間は、入力中と同じ縦に積んだ形にする。 */
  function updateLayout(): void {
    const hasTop = files.length > 0 || mentions.isOpen();
    composer.dataset.expanded = String(textExpanded || hasTop);
    composer.dataset.top = String(hasTop);
  }

  function hasContent(): boolean {
    return input.element.value.trim().length > 0 || files.length > 0;
  }

  /** 文字の欄の中身が変わるたびに呼ぶ。打ったときも、書きかけを入れ替えたときも、送って空にしたときもここを通る。 */
  function updateSubmit(): void {
    submit.disabled = sending || !hasContent();
    renderHighlight();
  }

  function syncFiles(): void {
    tray.set(files.map((item) => item.attachment));
    updateLayout();
    updateSubmit();
  }

  function addFiles(list: Iterable<File>): void {
    for (const file of list) {
      const image = file.type.startsWith("image/");
      files.push({
        file,
        attachment: { id: String(++nextId), name: file.name, kind: image ? "image" : "file", previewUrl: image ? URL.createObjectURL(file) : null },
      });
    }
    syncFiles();
  }

  async function send(): Promise<void> {
    if (sending || !hasContent()) return;
    sending = true;
    input.element.readOnly = true;
    updateSubmit();
    try {
      await onSend(input.element.value.trim(), files.map((item) => item.file));
      for (const item of files) if (typeof item.attachment.previewUrl === "string") URL.revokeObjectURL(item.attachment.previewUrl);
      files = [];
      input.element.value = "";
      input.element.blur();
    } finally {
      sending = false;
      input.element.readOnly = false;
      input.refresh();
      syncFiles();
    }
  }

  submit.addEventListener("click", () => void send());
  input.element.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
    if (plain && (event.key === "Enter" || event.key === "Tab") && mentions.acceptFirst()) {
      event.preventDefault();
      return;
    }
    if (event.key === "Escape" && mentions.isOpen()) {
      event.preventDefault();
      mentions.close();
      return;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void send();
    }
  });
  // 画像だけを写したときは添付にする。文字も一緒に写っているとき（文書から写したときなど）は、文字として貼る。
  input.element.addEventListener("paste", (event) => {
    const data = event.clipboardData;
    if (!data || data.files.length === 0 || data.types.includes("text/plain")) return;
    event.preventDefault();
    addFiles(Array.from(data.files));
  });

  const tools = document.createElement("div");
  tools.className = "composer-tools";
  const pickers = PICKERS.map((spec) => {
    const button = createIconButton(spec.icon, spec.label, `composer-button ${spec.className}`);
    const picker = document.createElement("input");
    picker.type = "file";
    picker.hidden = true;
    picker.multiple = spec.multiple;
    if (spec.accept) picker.accept = spec.accept;
    if (spec.capture) picker.setAttribute("capture", "environment");
    button.addEventListener("click", () => picker.click());
    picker.addEventListener("change", () => {
      addFiles(Array.from(picker.files ?? []));
      picker.value = "";
    });
    tools.append(button);
    return picker;
  });
  // 押下で入力欄のフォーカスが外れると、操作列が畳まれて位置が動き、clickが届かないため、フォーカスを動かさない。
  for (const button of [...tools.querySelectorAll("button"), submit]) {
    button.addEventListener("pointerdown", (event) => event.preventDefault());
  }
  composer.append(top, field, tools, submit, ...pickers);
  updateSubmit();
  return {
    element: composer,
    setPlaceholder(text) {
      input.element.placeholder = text;
      input.element.setAttribute("aria-label", text);
    },
    takeDraft() {
      const draft = { text: input.element.value, files };
      files = [];
      input.element.value = "";
      input.refresh();
      syncFiles();
      return draft;
    },
    restoreDraft(draft) {
      files = draft.files;
      input.element.value = draft.text;
      input.refresh();
      syncFiles();
    },
  };
}
