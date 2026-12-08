import { mergeVoiceDraft, voiceBarHeight } from "@atto/shared/voice";
import { call } from "../client/api";
import { haptic } from "../client/haptics";
import { play } from "../client/motion";
import { mentionParts } from "../client/posts";
import { onProfilesChange } from "../client/profiles";
import { canRecordVoice, startVoiceRecording, type VoiceRecording, VoiceStartError } from "../voice/recorder";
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
  editStatus: () => "none" | "unchanged" | "changed";
  /** 直せなくなった理由を示し、保存を止める。書いた文は消さず、新しい投稿へ写せるようにする。 */
  lockEdit: (reason: string) => void;
};

/** 保存を断られたことを、呼び出し側が入力欄へ知らせる。理由は入力欄の上に示し、書いた文は残す。lockなら、もう保存できないので保存を止める。 */
export class EditRefused extends Error {
  constructor(
    readonly reason: string,
    readonly lock = false,
  ) {
    super(reason);
  }
}

/** 入力欄で直す投稿。文と添付を直せる。添付は、元の添付を並べて外せ、新しい投稿と同じ操作で足せる。 */
export type PostEdit = {
  /** 直す前の文。 */
  text: string;
  /** 直す前の添付。入力欄の上に並べる。 */
  attachments: readonly Attachment[];
  /** 保存の前に文と残す添付を確かめ、断るならその理由を返す。 */
  check: (text: string, kept: readonly string[]) => string | null;
  /** 残す添付のIDと、足すファイルを渡す。断られたときは EditRefused を投げる。 */
  onSave: (text: string, kept: readonly string[], added: File[]) => Promise<void>;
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
 * 送った投稿を直す間は、上の段に直している投稿の出だしとやめるボタンを出し、元の添付を並べて、送信を保存に替える。添付は送るときと同じ操作で外し、足せる。
 */
export function createComposer(
  onSend: (text: string, files: File[]) => Promise<void>,
  recentAuthors: () => string[],
  openTextAttachment: (attach: (file: File) => void) => void,
  voiceOptions: { enabled: boolean; threadId: () => string | null } = { enabled: false, threadId: () => null },
): Composer {
  const composer = document.createElement("section");
  composer.className = "composer";
  composer.setAttribute("aria-label", "投稿の入力");
  let sending = false;
  let nextId = 0;
  let files: Draft["files"] = [];
  /** 直している投稿と、その間預かっている書きかけ。 */
  let editing: { edit: PostEdit; draft: Draft; locked: boolean; kept: Attachment[] } | null = null;

  const submit = createIconButton("send", "送信", "composer-button composer-submit");
  const input = createAutoGrowingTextarea(updateSubmit);
  const tray = createAttachmentTray((id) => {
    if (editing?.kept.some((item) => item.id === id)) editing.kept = editing.kept.filter((item) => item.id !== id);
    else {
      const removed = files.find((item) => item.attachment.id === id);
      if (typeof removed?.attachment.previewUrl === "string") URL.revokeObjectURL(removed.attachment.previewUrl);
      files = files.filter((item) => item !== removed);
    }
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
    // 末尾の改行は、後ろに文字が無いと行として描かれず、文字の欄と行の数がずれる。
    highlight.replaceChildren(...(mentionParts(text, "composer-mention", false) ?? [text]), " ");
    highlight.scrollTop = input.scrollTop;
  }
  input.addEventListener("scroll", () => (highlight.scrollTop = input.scrollTop), { passive: true });
  onProfilesChange(renderHighlight);

  /** 候補か添付の列を持つ間は、文字の欄の上に段を足す。 */
  function updateLayout(): void {
    composer.dataset.top = String(files.length > 0 || (editing?.kept.length ?? 0) > 0 || mentions.isOpen() || editing !== null);
  }

  function editChanged(): boolean {
    return editing !== null && (input.value.trim() !== editing.edit.text || editing.kept.length !== editing.edit.attachments.length || files.length > 0);
  }

  function hasContent(): boolean {
    if (editing) {
      const text = input.value.trim();
      const attached = editing.kept.length + files.length;
      const changed = editChanged();
      // 添付だけの投稿は、文が無くても成り立つ。
      return !editing.locked && changed && (text.length > 0 || attached > 0);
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
    setSubmit("send", "送信");
    // 直している間に足した添付は、保存したか捨てたかで、もう要らない。
    for (const item of files) if (typeof item.attachment.previewUrl === "string") URL.revokeObjectURL(item.attachment.previewUrl);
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
    tray.set([...(editing?.kept ?? []), ...files.map((item) => item.attachment)]);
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
    const refused = editing?.edit.check(input.value.trim(), editing.kept.map((item) => item.id));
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
        await editing.edit.onSave(input.value.trim(), editing.kept.map((item) => item.id), files.map((item) => item.file));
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
      if (e instanceof EditRefused && editing) {
        if (e.lock) editing.locked = true;
        showProblem(e.reason);
      }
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
    event.preventDefault();
    addFiles(Array.from(data.files));
  });

  const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
  const accepting = () => composer.checkVisibility() && !sending && !input.readOnly;
  let dragDepth = 0;
  let focusedBeforeDrag = false;
  addEventListener("dragenter", (event) => {
    if (!carriesFiles(event) || !accepting()) return;
    if (dragDepth === 0) {
      focusedBeforeDrag = document.activeElement === input;
      input.focus({ preventScroll: true });
    }
    dragDepth += 1;
  });
  addEventListener("dragleave", (event) => {
    if (!carriesFiles(event) || dragDepth === 0) return;
    dragDepth -= 1;
    if (dragDepth === 0 && !focusedBeforeDrag) input.blur();
  });
  addEventListener("dragover", (event) => {
    if (!carriesFiles(event) || !event.dataTransfer) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = accepting() ? "copy" : "none";
  });
  addEventListener("drop", (event) => {
    if (!carriesFiles(event) || !event.dataTransfer) return;
    event.preventDefault();
    dragDepth = 0;
    if (!accepting()) return;
    addFiles(Array.from(event.dataTransfer.files));
    input.focus({ preventScroll: true });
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
  const textButton = createIconButton("clipboard", "テキスト添付", "composer-button composer-text");
  textButton.addEventListener("click", () => openTextAttachment((file) => addFiles([file])));
  tools.append(textButton);

  // 音声入力（Meplyの1行波形UIを踏襲）。サーバーで有効かつブラウザが録音できるときだけマイクを出す。
  const WAVE_BARS = 36;
  const micButton = createIconButton("microphone", "音声で入力", "composer-button composer-mic");
  micButton.hidden = !(voiceOptions.enabled && canRecordVoice());

  const voiceRow = document.createElement("div");
  voiceRow.className = "composer-voice";
  voiceRow.hidden = true;
  const voiceCancel = createIconButton("close", "録音を中止", "composer-button composer-voice-cancel");
  const voiceWave = document.createElement("div");
  voiceWave.className = "composer-voice-wave";
  voiceWave.setAttribute("aria-hidden", "true");
  const waveBars = Array.from({ length: WAVE_BARS }, () => {
    const bar = document.createElement("span");
    voiceWave.append(bar);
    return bar;
  });
  const voiceTime = document.createElement("span");
  voiceTime.className = "composer-voice-time";
  voiceTime.textContent = "0:00";
  const voiceStatus = document.createElement("span");
  voiceStatus.className = "composer-voice-status";
  voiceStatus.hidden = true;
  const voiceRetry = createIconButton("refresh", "もう一度変換", "composer-button composer-voice-retry");
  voiceRetry.hidden = true;
  const voiceDone = createIconButton("check", "文字にする", "composer-button composer-voice-done");
  voiceRow.append(voiceCancel, voiceWave, voiceTime, voiceStatus, voiceRetry, voiceDone);

  let recording: VoiceRecording | null = null;
  let lastPcm: Uint8Array<ArrayBuffer> | null = null;
  let voicePhase: "idle" | "recording" | "transcribing" | "failed" = "idle";
  let waveLevels: number[] = Array(WAVE_BARS).fill(0);
  let voiceStartedAt = 0;
  let voiceClock: number | undefined;

  function renderWave(): void {
    for (let i = 0; i < WAVE_BARS; i++) waveBars[i]!.style.setProperty("--level", String(waveLevels[i] ?? 0));
  }

  function formatSeconds(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function setVoicePhase(phase: typeof voicePhase, message?: string): void {
    voicePhase = phase;
    window.clearInterval(voiceClock);
    voiceClock = undefined;
    if (phase === "idle") {
      delete composer.dataset.voicePhase;
      voiceRow.hidden = true;
      delete voiceDone.dataset.spinning;
      voiceDone.disabled = false;
      return;
    }
    composer.dataset.voicePhase = phase;
    voiceRow.hidden = false;
    voiceWave.hidden = phase !== "recording";
    voiceTime.hidden = phase !== "recording";
    voiceStatus.hidden = phase === "recording";
    voiceRetry.hidden = phase !== "failed";
    voiceDone.hidden = phase === "failed";
    if (phase === "recording") {
      voiceDone.disabled = false;
      delete voiceDone.dataset.spinning;
      voiceStartedAt = Date.now();
      voiceTime.textContent = "0:00";
      voiceClock = window.setInterval(() => {
        voiceTime.textContent = formatSeconds(Date.now() - voiceStartedAt);
      }, 250);
    } else if (phase === "transcribing") {
      voiceStatus.textContent = "文字に起こしています…";
      voiceStatus.dataset.error = "false";
      voiceDone.disabled = true;
      voiceDone.dataset.spinning = "true";
    } else if (phase === "failed") {
      voiceStatus.textContent = message ?? "音声を文字にできませんでした";
      voiceStatus.dataset.error = "true";
      delete voiceDone.dataset.spinning;
    }
  }

  async function transcribe(pcm: Uint8Array<ArrayBuffer>): Promise<void> {
    lastPcm = pcm;
    setVoicePhase("transcribing");
    try {
      const threadId = voiceOptions.threadId();
      const endpoint = threadId ? `/api/voice/transcribe?thread=${encodeURIComponent(threadId)}` : "/api/voice/transcribe";
      const headers: Record<string, string> = { "Content-Type": "application/octet-stream" };
      const draftSnippet = [...input.value.trim()].slice(-200).join("");
      if (draftSnippet) headers["X-Atto-Voice-Draft"] = encodeURIComponent(draftSnippet);
      const result = await call<{ text: string; no_speech: boolean }>(endpoint, {
        method: "POST",
        headers,
        body: pcm,
      });
      if (voicePhase !== "transcribing") return;
      lastPcm = null;
      if (!result.no_speech && result.text.trim()) {
        input.value = mergeVoiceDraft(input.value, result.text.trim());
        updateSubmit();
        haptic("confirm");
      } else {
        haptic("tick");
      }
      setVoicePhase("idle");
      input.focus({ preventScroll: true });
    } catch (e) {
      if (voicePhase !== "transcribing") return;
      haptic("reject");
      setVoicePhase("failed", e instanceof Error ? e.message : "音声を文字にできませんでした");
    }
  }

  async function stopAndTranscribe(): Promise<void> {
    const active = recording;
    if (!active || voicePhase !== "recording") return;
    recording = null;
    try {
      const pcm = await active.stop();
      if (!pcm) {
        haptic("tick");
        setVoicePhase("idle");
        return;
      }
      await transcribe(pcm);
    } catch (e) {
      haptic("reject");
      setVoicePhase("failed", e instanceof Error ? e.message : "録音の変換に失敗しました");
    }
  }

  micButton.addEventListener("click", async () => {
    if (sending || voicePhase !== "idle") return;
    haptic("tick");
    waveLevels = Array(WAVE_BARS).fill(0);
    renderWave();
    try {
      recording = await startVoiceRecording({
        onLevel(peak) {
          waveLevels.shift();
          waveLevels.push(voiceBarHeight(peak));
          renderWave();
        },
        onLimit() {
          void stopAndTranscribe();
        },
      });
      setVoicePhase("recording");
    } catch (e) {
      haptic("reject");
      showProblem(e instanceof VoiceStartError ? e.message : "録音を始められません");
    }
  });

  voiceCancel.addEventListener("click", () => {
    recording?.cancel();
    recording = null;
    lastPcm = null;
    haptic("tick");
    setVoicePhase("idle");
  });

  voiceDone.addEventListener("click", () => {
    void stopAndTranscribe();
  });

  voiceRetry.addEventListener("click", () => {
    if (!lastPcm) {
      setVoicePhase("idle");
      return;
    }
    haptic("tick");
    void transcribe(lastPcm);
  });

  const actions = document.createElement("div");
  actions.className = "composer-actions";
  actions.append(micButton, submit);

  // 押下で文字の欄のフォーカスが外れるとキーボードが閉じ、画面の高さが変わってclickが届かないことがあるので、フォーカスを動かさない。
  for (const button of [...tools.querySelectorAll("button"), ...actions.querySelectorAll("button"), ...voiceRow.querySelectorAll("button"), editCancel]) {
    button.addEventListener("pointerdown", (event) => event.preventDefault());
  }
  composer.append(top, field, tools, actions, voiceRow, ...pickers);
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
      editing = { edit, draft: { text: input.value, files }, locked: false, kept: [...edit.attachments] };
      files = [];
      input.value = edit.text;
      composer.dataset.editing = "true";
      editExcerpt.textContent = edit.text.split("\n")[0] || "添付だけの投稿";
      editBar.hidden = false;
      setSubmit("check", "保存");
      syncFiles();
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    },
    cancelEdit: endEdit,
    editStatus: () => (editing === null ? "none" : editChanged() ? "changed" : "unchanged"),
    lockEdit(reason) {
      if (!editing) return;
      editing.locked = true;
      showProblem(reason);
      updateSubmit();
    },
  };
}
