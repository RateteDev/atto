import { createIcon } from "./Icon";
import "./SettingsField.css";

export type SettingsField<T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> = {
  /** グループのカードへ行として入れる。 */
  element: HTMLElement;
  input: T;
};

function wrap<T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
  input: T,
  label: string,
): SettingsField<T> {
  input.className = "settings-field-input";
  input.setAttribute("aria-label", label);
  input.spellcheck = false;
  const element = document.createElement("div");
  element.className = "settings-field";
  element.append(input);
  return { element, input };
}

/**
 * カードに入れる1行の入力欄。
 * secretは入力した文字を画面に出さない。type="password"にすると端末のパスワード管理が保存を促すため、マスクはCSSで行う。
 */
export function createSettingsTextField(options: {
  label: string;
  placeholder: string;
  secret?: boolean;
}): SettingsField<HTMLInputElement> {
  const input = document.createElement("input");
  input.type = "text";
  input.placeholder = options.placeholder;
  input.autocomplete = "off";
  input.autocapitalize = "none";
  if (options.secret) input.dataset.secret = "true";
  return wrap(input, options.label);
}

export function createSettingsSelectField(options: { label: string; options: readonly string[] }): SettingsField<HTMLSelectElement> {
  const select = document.createElement("select");
  select.append(...options.options.map((value) => new Option(value, value)));
  const field = wrap(select, options.label);
  const chevron = createIcon("chevron");
  chevron.classList.add("settings-field-chevron");
  field.element.classList.add("settings-field-select");
  field.element.append(chevron);
  return field;
}

/**
 * カードに入れる複数行の入力欄。高さは内容に合わせて伸び、入力欄の中ではスクロールしない。
 * 欄の中でスクロールすると、欄の上で始めたスワイプがページを動かさなくなる。
 */
export function createSettingsTextArea(options: {
  label: string;
  placeholder: string;
  rows?: number;
}): SettingsField<HTMLTextAreaElement> {
  const input = document.createElement("textarea");
  input.rows = options.rows ?? 3;
  input.style.setProperty("--rows", String(input.rows));
  input.placeholder = options.placeholder;
  return wrap(input, options.label);
}
