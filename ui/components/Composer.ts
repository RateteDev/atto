import { type Attachment, createAttachmentTray } from "./AttachmentTray";
import { createAutoGrowingTextarea } from "./AutoGrowingTextarea";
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
 * Meplyと同じ位置に＋と送信を置いた入力欄。入力か添付があるときだけ送信が押せる。
 * ＋は端末のファイルの選択を開き、選んだファイルは送るまで入力欄の上に並べる。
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
  const picker = document.createElement("input");
  picker.type = "file";
  picker.multiple = true;
  picker.hidden = true;

  /** 上の段に候補か添付の列を持つ間は、入力中と同じ縦に積んだ形にする。 */
  function updateLayout(): void {
    const hasTop = files.length > 0 || mentions.isOpen();
    composer.dataset.expanded = String(textExpanded || hasTop);
    composer.dataset.top = String(hasTop);
  }

  function hasContent(): boolean {
    return input.element.value.trim().length > 0 || files.length > 0;
  }

  function updateSubmit(): void {
    submit.disabled = sending || !hasContent();
  }

  function syncFiles(): void {
    tray.set(files.map((item) => item.attachment));
    updateLayout();
    updateSubmit();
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
  const add = createIconButton("plus", "ファイルを添付", "composer-button composer-add");
  add.addEventListener("click", () => picker.click());
  picker.addEventListener("change", () => {
    for (const file of Array.from(picker.files ?? [])) {
      const image = file.type.startsWith("image/");
      files.push({
        file,
        attachment: { id: String(++nextId), name: file.name, kind: image ? "image" : "file", previewUrl: image ? URL.createObjectURL(file) : null },
      });
    }
    picker.value = "";
    syncFiles();
  });
  // 押下で入力欄のフォーカスが外れると、操作列が畳まれて位置が動き、clickが届かないため、フォーカスを動かさない。
  for (const button of [add, submit]) {
    button.addEventListener("pointerdown", (event) => event.preventDefault());
  }
  composer.append(top, input.element, add, submit, picker);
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
