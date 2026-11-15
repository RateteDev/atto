import "./FileNameLabel.css";

/**
 * 添付の右下に薄く重ねるファイル名の札。画像・HTML・文字のプレビューと、送った画像のタイルで同じ札を使い、
 * どの添付も右下を見れば名前が分かるようにそろえる。置き場所の要素は position を持つこと。
 */
export function createFileNameLabel(name: string): HTMLElement {
  const label = document.createElement("span");
  label.className = "file-name-label";
  label.textContent = name;
  return label;
}
