import { agentProfiles, createAvatar } from "../client/profiles";
import "./MentionSuggestions.css";

export type MentionSuggestions = {
  element: HTMLElement;
  /** Enter・Tabで最初の候補を入れる。入れたらtrue。 */
  acceptFirst: () => boolean;
  close: () => void;
  isOpen: () => boolean;
};

/**
 * カーソルの手前にある書きかけの@呼びかけ。英数字の直後の@はメールアドレスなどなので呼びかけにしない。
 * 日本語の入力では全角の＠になりやすいので、それも呼びかけの書き始めとして受け、入れるときに半角へ直す。
 */
const PARTIAL = /(?:^|[^\p{L}\p{N}_])([@＠])([^\s@＠]*)$/u;

/** 入力欄が高くなりすぎないよう、一度に出すのはここまで。ほかの相手は名前を打って絞り込めば出る。 */
const MAX_CANDIDATES = 3;

/**
 * 入力欄の上に縦に並べる@呼びかけの候補。呼べるのはエージェントで、このスレッドで最近書いた順に先に出す。
 * 押すと「@名前 」を入れる。サーバーは名前の後ろに続く文字を区切りとして見ないので、空白を足して書き続けられるようにする。
 */
export function createMentionSuggestions(
  input: HTMLTextAreaElement,
  recentAuthors: () => string[],
  onToggle: () => void,
): MentionSuggestions {
  const row = document.createElement("div");
  row.className = "mention-suggestions";
  row.setAttribute("role", "listbox");
  row.setAttribute("aria-label", "呼びかける相手");
  row.hidden = true;
  let names: string[] = [];
  /** Escで閉じたあとは、次に文字を打つまで出さない。 */
  let dismissed = false;

  function partial(): { start: number; query: string } | null {
    if (input.selectionStart !== input.selectionEnd) return null;
    const before = input.value.slice(0, input.selectionStart);
    const m = PARTIAL.exec(before);
    return m ? { start: before.length - m[1]!.length - m[2]!.length, query: m[2]!.toLowerCase() } : null;
  }

  function candidates(query: string): string[] {
    const recent = recentAuthors();
    const rank = (id: string) => {
      const i = recent.indexOf(id);
      return i < 0 ? recent.length : i;
    };
    return agentProfiles()
      .filter((p) => p.name.toLowerCase().startsWith(query))
      .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
      .slice(0, MAX_CANDIDATES)
      .map((p) => p.name);
  }

  function setOpen(open: boolean): void {
    if (row.hidden === !open) return;
    row.hidden = !open;
    onToggle();
  }

  function render(): void {
    const found = dismissed || document.activeElement !== input ? null : partial();
    const next = found ? candidates(found.query) : [];
    if (next.join("\n") !== names.join("\n")) {
      names = next;
      const ids = new Map(agentProfiles().map((p) => [p.name, p.id]));
      row.replaceChildren(
        ...names.map((name) => {
          const option = document.createElement("button");
          option.type = "button";
          option.className = "mention-option";
          option.setAttribute("role", "option");
          const label = document.createElement("span");
          label.textContent = name;
          option.append(createAvatar(ids.get(name)!), label);
          // 押下で文字の欄のフォーカスが外れるとキーボードが閉じるので、フォーカスを動かさない。
          option.addEventListener("pointerdown", (event) => event.preventDefault());
          option.addEventListener("click", () => accept(name));
          return option;
        }),
      );
      row.scrollLeft = 0;
    }
    setOpen(names.length > 0);
  }

  function accept(name: string): void {
    const found = partial();
    if (!found) return;
    const end = input.selectionStart;
    const after = input.value.slice(end);
    const insert = `@${name}${/^\s/.test(after) ? "" : " "}`;
    input.setRangeText(insert, found.start, end, "end");
    if (/^\s/.test(after)) input.setSelectionRange(found.start + insert.length + 1, found.start + insert.length + 1);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  }

  input.addEventListener("input", () => {
    dismissed = false;
    render();
  });
  for (const type of ["click", "keyup", "focus", "blur"]) input.addEventListener(type, render);

  return {
    element: row,
    acceptFirst() {
      if (row.hidden || names.length === 0) return false;
      accept(names[0]!);
      return true;
    },
    close() {
      dismissed = true;
      render();
    },
    isOpen: () => !row.hidden,
  };
}
