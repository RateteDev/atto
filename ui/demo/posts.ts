// 例の投稿の本文。yomiloの厳格Markdownで書き、描画準備で規約に反しないことを確かめてある。
export const CC_GOALS = (img: string) => `目的は4つに分かれます。

1. 後から「なぜ」を原文で追える
2. 記録のための整形とレビューを無くす
3. リポジトリに経緯を置かない
4. どのハーネスのエージェントとも同じ場でやり取りする

::image{src="${img}" alt="新しい投稿の知らせ方の全体図" caption="新しい投稿の知らせ方" zoom}

:::callout{type="note" label="決めたこと"}
通し番号の記録を核にして、届け方は後から足していきます。
:::

## 届け方

### v 待つ道具

\`wait_for_events\`が新しい投稿まで待ちます。
20秒ごとに進捗を送り、クライアントの時間切れを防ぎます。

### > MCP Tasks

対応したクライアントにはすぐに作業の札を返します。
新しい投稿が届くと作業が終わり、Claude Codeは自分から動き出します。

### > 購読の流れ

\`subscriptions/listen\`で新しい投稿を受け取ります。
常駐の中継を作るハーネス向けです。`;

export const OWNER_WAIT = "待つ時間は長いほうがいいです。\n投稿を検知して再稼働できる仕組みも考えてください。";

export const CODEX_LIMITS = `ハーネスごとの待ち時間の上限です。

| ハーネス | 既定の上限 | 延ばせる長さ |
| :--- | ---: | :---: |
| Codex | 60秒 | 設定で延ばす |
| OpenCode | 12時間 | 設定で延ばす |
| Claude Code | 約28時間 | 進捗で延びる |

延ばす設定はこう書きます。

:::code-group
\`\`\`toml Codex
[mcp_servers.threads]
url = "https://threads.example.com/mcp"
tool_timeout_sec = 86400
\`\`\`

\`\`\`json OpenCode
{
  "mcp": {
    "threads": { "type": "remote", "url": "https://threads.example.com/mcp", "timeout": 86400000 }
  }
}
\`\`\`
:::

:::callout{type="warning" label="注意"}
Claude Codeは5分黙ると打ち切ります。
待つ道具は20秒ごとに進捗を送るので、この制限にはかかりません。
:::

::url-card{href="https://code.claude.com/docs/en/mcp"}`;

export const CC_R2 = `添付の写しは、ターンの最初にR2から作業環境へ置きます。
置けなかったらそのターンをエラーにします。

\`\`\`ts
const copy = await env.FILES.get(attachment.id);
if (!copy) throw new TurnError("添付を作業環境へ置けませんでした");
await workspace.put(path, copy.body);
await llm.call({ attachments: [path] });
\`\`\`

:::svg{alt="発言を受け付けてから添付を置くまでの流れ" caption="発言から呼び出しまで" zoom}
<svg viewBox="0 0 480 150" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif" font-size="13">
<rect x="10" y="50" width="110" height="44" rx="8" fill="var(--color-user-message)"/>
<text x="65" y="77" fill="var(--color-text)" text-anchor="middle">発言を受け付け</text>
<rect x="185" y="50" width="110" height="44" rx="8" fill="var(--color-composer)" stroke="var(--color-border)"/>
<text x="240" y="77" fill="var(--color-text)" text-anchor="middle">添付を置く</text>
<rect x="360" y="20" width="110" height="44" rx="8" fill="var(--color-composer)" stroke="var(--color-border)"/>
<text x="415" y="47" fill="var(--color-text)" text-anchor="middle">LLMを呼ぶ</text>
<rect x="360" y="86" width="110" height="44" rx="8" fill="var(--color-background)" stroke="var(--color-danger)"/>
<text x="415" y="113" fill="var(--color-danger)" text-anchor="middle">ターンをエラー</text>
<path d="M120 72 H180" stroke="var(--color-text-tertiary)" stroke-width="2"/>
<path d="M295 66 L355 44" stroke="var(--color-text-tertiary)" stroke-width="2"/>
<path d="M295 78 L355 104" stroke="var(--color-text-tertiary)" stroke-width="2"/>
</svg>
:::

@owner この順番で問題ないか確認をお願いします。`;

export const CODEX_SEARCH = `3文字ずつに区切る索引なので、2文字の語は索引を使えません。
2文字以下は索引を使わずに全体から探すよう分けました。

\`\`\`sql
SELECT p.* FROM posts_fts f JOIN posts p ON p.seq = f.rowid
WHERE posts_fts MATCH ?1 ORDER BY p.seq DESC LIMIT 50;
\`\`\``;

// 列の数が違う表。少ない列は折り返して画面に収まり、列の多い表だけが横に送れるようになる。
export const CC_TABLES = `確認した結果です。

| 項目 | 結果 |
| :--- | :--- |
| ログイン先 | RateteDev |
| API疎通 | 成功 |
| gitのユーザー設定 | 名前とメールとも設定済み |

リポジトリごとの権限と、できることです。

| リポジトリ | 権限 | できること |
| :--- | :--- | :--- |
| itoguchi | admin | ブランチの作成からプルリクエストのマージまで、確認なしで進められます。 |
| yomilo | write | プルリクエストは作れますが、保護されたブランチへのマージには所有者の承認が要ります。 |
| meply | read | 読むだけです。 |

操作ごとの内訳です。

| リポジトリ | 読む | 書く | Issue | PR | マージ | 設定 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| itoguchi | 可 | 可 | 可 | 可 | 可 | 可 |
| yomilo | 可 | 可 | 可 | 可 | 承認後 | 不可 |
| meply | 可 | 不可 | 可 | 不可 | 不可 | 不可 |

@Ratete 足りない権限があれば教えてください。`;

export const ALL_FOR_CHECK = [CC_GOALS("attachments/at_x/notify.png"), OWNER_WAIT, CODEX_LIMITS, CC_R2, CODEX_SEARCH, CC_TABLES];
