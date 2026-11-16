import { haptic } from "../client/haptics";
import { play } from "../client/motion";
import { mentionPattern, onProfilesChange } from "../client/profiles";
import { type Attachment, createAttachmentTray } from "./AttachmentTray";
import { createAutoGrowingTextarea } from "./AutoGrowingTextarea";
import { createIcon, type IconName } from "./Icon";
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
  /** 送った投稿の文を入力欄へ戻して直す。書きかけは預かり、直し終えるかやめたときに戻す。 */
  startEdit: (edit: PostEdit) => void;
  /** 直すのをやめて、預かった書きかけを戻す。直していなければ何もしない。 */
  cancelEdit: () => void;
  /** 直せなくなった理由を示し、保存を止める。書いた文は消さず、新しい投稿へ写せるようにする。 */
  lockEdit: (reason: string) => void;
};

/** 入力欄で直す投稿。直すのは文だけで、添付は足しも外しもしない。 */
export type PostEdit = {
  /** 直す前の文。 */
  text: string;
  /** 文を空にして保存してよいか。添付だけの投稿は、文が無くても成り立つ。 */
  allowEmpty: boolean;
  /** 保存の前に文を確かめ、断るならその理由を返す。 */
  check: (text: string) => string | null;
  onSave: (text: string) => Promise<void>;
  /** 保存したか、やめたかで、直し終えたときに呼ぶ。 */
  onEnd: () => void;
};

/**
 * 添付の入口。カメラ・ギャラリー・ファイルを並べ、選ぶ画面を1回で開けるようにする。
 * どの画面を開くかは accept と capture で端末に伝え、Androidのアプリはそれを見て撮影・写真の選択・ファイルの選択を開き分ける。
 */
const PICKERS: { icon: IconName; label: string; className: string; accept?: string; capture?: boolean; multiple: boolean }[] = [
  { icon: "camera", label: "写真を撮って添付", className: "composer-camera", accept: "image/*", capture: true, multiple: false },
  { icon: "photo", label: "写真や動画を添付", className: "composer-gallery", accept: "image/*,video/*", multiple: true },
  { icon: "folder", label: "ファイルを選んで添付", className: "composer-file", accept: "*/*", multiple: true },
];

/**
 * 左下に添付のボタン、右下に送信を置いた入力欄。入力か添付があるときだけ送信が押せる。
 * 選んだファイルや貼り付けた画像は、送るまで入力欄の上に並べる。
 * 送信が失敗したら、書いた文と添付を残して送り直せるようにする。
 * @を打つと、呼びかける相手の候補を同じ上の段に並べる。recentAuthorsは、開いているスレッドで最近書いた参加者のID。
 * 送った投稿を直す間は、上の段に直している投稿の出だしとやめるボタンを出し、添付のボタンを隠して、送信を保存に替える。
 */
export function createComposer(onSend: (text: string, files: File[]) => Promise<void>, recentAuthors: () => string[]): Composer {
  const composer = document.createElement("section");
  composer.className = "composer";
  composer.setAttribute("aria-label", "投稿の入力");
  let sending = false;
  let nextId = 0;
  let files: Draft["files"] = [];
  /** 直している投稿と、その間預かっている書きかけ。 */
  let editing: { edit: PostEdit; draft: Draft; locked: boolean } | null = null;

  const submit = createIconButton("send", "送信", "composer-button composer-submit");
  const input = createAutoGrowingTextarea(updateSubmit);
  const tray = createAttachmentTray((id) => {
    const removed = files.find((item) => item.attachment.id === id);
    if (typeof removed?.attachment.previewUrl === "string") URL.revokeObjectURL(removed.attachment.previewUrl);
    files = files.filter((item) => item !== removed);
    syncFiles();
  });
  const mentions = createMentionSuggestions(input, recentAuthors, updateLayout);
  // 候補と添付の列は、文字の欄の上の同じ段に積む。
  const top = document.createElement("div");
  top.className = "composer-top";
  const editBar = document.createElement("div");
  editBar.className = "composer-edit";
  editBar.hidden = true;
  const editLabel = document.createElement("span");
  editLabel.className = "composer-edit-label";
  editLabel.textContent = "編集中";
  const editExcerpt = document.createElement("span");
  editExcerpt.className = "composer-edit-excerpt";
  const editCancel = createIconButton("close", "編集をやめる", "composer-edit-cancel");
  editBar.append(createIcon("edit"), editLabel, editExcerpt, editCancel);
  const problem = document.createElement("p");
  problem.className = "composer-problem";
  problem.setAttribute("role", "alert");
  problem.hidden = true;
  top.append(editBar, problem, mentions.element, tray.element);

  /**
   * 文字の欄は一部の文字だけに色を付けられないので、欄の文字を透明にし、裏に同じ文字を並べた層で@呼びかけに色を付ける。
   * カーソルと選択は文字の欄のものがそのまま見える。
   */
  const highlight = document.createElement("div");
  highlight.className = "composer-highlight";
  highlight.setAttribute("aria-hidden", "true");
  const field = document.createElement("div");
  field.className = "composer-field";
  field.append(highlight, input);

  function renderHighlight(): void {
    const text = input.value;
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
    highlight.scrollTop = input.scrollTop;
  }
  input.addEventListener("scroll", () => (highlight.scrollTop = input.scrollTop), { passive: true });
  onProfilesChange(renderHighlight);

  /** 候補か添付の列を持つ間は、文字の欄の上に段を足す。 */
  function updateLayout(): void {
    composer.dataset.top = String(files.length > 0 || mentions.isOpen() || editing !== null);
  }

  function hasContent(): boolean {
    if (editing) {
      const text = input.value.trim();
      return !editing.locked && text !== editing.edit.text && (text.length > 0 || editing.edit.allowEmpty);
    }
    return input.value.trim().length > 0 || files.length > 0;
  }

  function showProblem(reason: string): void {
    problem.textContent = reason;
    problem.hidden = false;
    play(problem, "shake");
  }

  /** 送信のボタンを、直している間は保存に替える。 */
  function setSubmit(icon: IconName, label: string): void {
    submit.querySelector("svg")?.replaceWith(createIcon(icon));
    submit.setAttribute("aria-label", label);
    submit.title = label;
  }

  function endEdit(): void {
    if (!editing) return;
    const { edit, draft } = editing;
    editing = null;
    composer.dataset.editing = "false";
    editBar.hidden = true;
    problem.hidden = true;
    tools.hidden = false;
    setSubmit("send", "送信");
    files = draft.files;
    input.value = draft.text;
    syncFiles();
    edit.onEnd();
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
    const refused = editing?.edit.check(input.value.trim());
    if (refused) {
      haptic("reject");
      showProblem(refused);
      return;
    }
    sending = true;
    input.readOnly = true;
    // 送っている間は、送信のボタンの中で輪を回して、押したことが届いていると示す。
    submit.dataset.spinning = "true";
    updateSubmit();
    try {
      if (editing) {
        await editing.edit.onSave(input.value.trim());
        haptic("confirm");
        input.blur();
        endEdit();
        return;
      }
      await onSend(input.value.trim(), files.map((item) => item.file));
      haptic("confirm");
      for (const item of files) if (typeof item.attachment.previewUrl === "string") URL.revokeObjectURL(item.attachment.previewUrl);
      files = [];
      input.value = "";
      input.blur();
    } catch (e) {
      haptic("reject");
      throw e;
    } finally {
      sending = false;
      delete submit.dataset.spinning;
      input.readOnly = false;
      syncFiles();
    }
  }

  // 失敗の理由は呼び出し側が画面に示すので、ここでは拾うだけにする。
  submit.addEventListener("click", () => void send().catch(() => {}));
  editCancel.addEventListener("click", endEdit);
  input.addEventListener("input", () => {
    if (editing && !editing.locked) problem.hidden = true;
  });
  input.addEventListener("keydown", (event) => {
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
    if (event.key === "Escape" && editing) {
      event.preventDefault();
      endEdit();
      return;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void send().catch(() => {});
    }
  });
  // 画像だけを写したときは添付にする。文字も一緒に写っているとき（文書から写したときなど）は、文字として貼る。
  input.addEventListener("paste", (event) => {
    const data = event.clipboardData;
    if (!data || data.files.length === 0 || data.types.includes("text/plain")) return;
    // 直している間は添付を足せない。
    if (editing) return event.preventDefault();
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
  // 押下で文字の欄のフォーカスが外れるとキーボードが閉じ、画面の高さが変わってclickが届かないことがあるので、フォーカスを動かさない。
  for (const button of [...tools.querySelectorAll("button"), submit, editCancel]) {
    button.addEventListener("pointerdown", (event) => event.preventDefault());
  }
  composer.append(top, field, tools, submit, ...pickers);
  updateSubmit();
  return {
    element: composer,
    setPlaceholder(text) {
      input.placeholder = text;
      input.setAttribute("aria-label", text);
    },
    takeDraft() {
      const draft = { text: input.value, files };
      files = [];
      input.value = "";
      syncFiles();
      return draft;
    },
    restoreDraft(draft) {
      files = draft.files;
      input.value = draft.text;
      syncFiles();
    },
    startEdit(edit) {
      // 別の投稿を直していたら、先にやめて書きかけを戻す。
      endEdit();
      editing = { edit, draft: { text: input.value, files }, locked: false };
      files = [];
      input.value = edit.text;
      composer.dataset.editing = "true";
      editExcerpt.textContent = edit.text.split("\n")[0] || "添付だけの投稿";
      editBar.hidden = false;
      tools.hidden = true;
      setSubmit("check", "保存");
      syncFiles();
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    },
    cancelEdit: endEdit,
    lockEdit(reason) {
      if (!editing) return;
      editing.locked = true;
      showProblem(reason);
      updateSubmit();
    },
  };
}
