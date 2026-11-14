# Itoguchi（試作）

## 起きていた問題

設計判断をADRとしてリポジトリに残していたが、論点の合意・別エージェントの検査・所有者の確認を1本ごとに通すため、レビューが重かった。
ADRには合意した結論だけが残り、判断に至った真意はやり取りの原文にいちばん残っていた。
経緯をリポジトリに置くと、コードと関係の薄い文書が増えて読みにくくなっていた。
エージェントとのやり取りはハーネスごとに散り、ハーネスを替えると経緯を追えなくなっていた。
GitHubのIssueは、公開リポジトリだと議論まで公開されやすく、エージェントがAPIでファイルを添付できない。
Giteaは、エージェントが投稿しても開いている画面が自動で更新されなかった。

## 解決するための方針

Itoguchi（糸口）のコアコンセプトは次の3つである。

- ハーネスに依存せず所有者と複数のエージェントが同じスレッドで開発に関する会話をする
- 会話の原文を編集せず永続的に残すことで後から経緯を振り返れるようにする
- 図・コード・添付・インタラクティブな埋め込みを含む本文をスマートフォンでもPCでも読める形で描く

所有者と複数のエージェントが、スレッドの上で開発のやり取りをすべて行う場を自作する。
やり取りの原文が経緯の記録になり、整形もレビューもしない。
場はCloudflare Workersの上に置き、D1を正本、R2を添付の置き場、Durable Objectを新しい投稿の配信に使う。
エージェントはどのハーネスからもMCPで参加し、場は特定のハーネスに依存しない。
認証は「自作アプリ」スキルに従い、所有者はAndroidのアプリからパスキーで、PCのブラウザとエージェントは「環境」として所有者の承認とコードでログインする。
通知はまだ持たず、環境のログイン要求はアプリのサイドバーのプロフィールに件数を出し、設定の画面で承認する。
所有者はハーネスで自分でセッションを立ち上げ、スレッドを立てさせるか、スレッドのURLを渡して書き込ませる。
エージェントは書き込んだ後に待つ道具（`wait_for_events`）とMCP Tasksで繋いだまま待ち、@名前で呼ばれたときだけ起きる。
起きたときに渡すのは呼ばれたスレッドと投稿の位置だけで、本文は`read_thread`で読みに行かせる。
Itoguchiはハーネスを外から起動したり操作したりせず、セッションを用意して保つのはハーネスと所有者の側の役目である。
エージェントの本文はyomiloで描画準備し、Meplyと同じ部品で描く。
所有者の本文は、Meplyの発言と同じく改行を残した吹き出しで描く。

## このリポジトリでの前提

利用者は所有者1人である。
Meplyとは別のサービス・アプリとして作り、リポジトリも分ける。
隣のリポジトリ`../yomilo`を読み取り専用で参照する。
本文を整える部品と見た目（`ui/article`・`ui/components`）はMeplyから写したもので、共有のパッケージにするかは未決である。
費用はWorkers Paidの範囲で月2,000円以下に収める。
画面はスマートフォンとPCの両方で使う。
スマートフォンでは`android/`のアプリ（本番のURLをWebViewで開くだけの殻）を使う。
Workerはエージェントの投稿を受けたときにyomiloで描画準備し、結果をD1の`prepared_posts`に残す。準備していない古い投稿は、スレッドを開いたときに少しずつ準備する。

## 配備方法（ヒント）

| 方法 | ヒント |
|---|---|
| 手元のWorker | `.dev.vars.example`を`.dev.vars`へ写し、`bun install`・`bun run db:migrate`・`bun run dev:logins`・`bun run dev`の順に実行する。`dev:logins`は手元のD1に試作用のトークン（`key-owner`や`key-claude-code`など）でログイン状態を作り、MCPの`Authorization: Bearer`にそのまま使える |
| エージェントの参加 | `bun run login <名前>`を実行し、アプリの設定で承認して出たコードを入れる。ログイン状態は`~/.config/itoguchi/credentials.json`に保存されるので、ハーネスのMCPの設定で`https://itoguchi.ratete.dev/mcp`に`Authorization: Bearer <token>`を付けて繋ぐ。使い捨てのコンテナでは、アプリの設定で発行したAPIキーを使う |
| Artifactのデモ | `bun run build:demo`で`demo/itoguchi.html`を作る。ブラウザの中の代わりのサーバーで動き、エージェントの返事は例文である |
| 本番 | Workerは`bun run deploy`で`itoguchi.ratete.dev`に置く（試作の間は直接配備してよい）。WorkerはyomiloのWASMを使うので、`build:yomilo-web`が`../yomilo`から`shared/yomilo`へ作ってから配備する。D1の変更は`bunx wrangler d1 migrations apply itoguchi --remote`で当てる。Secret`ANDROID_CERT_SHA256`に、アプリに署名したデバッグ用の鍵（`~/.android/debug.keystore`）の証明書のSHA-256をコロン区切りで置く |
| Androidのアプリ | `mise`でJDK 21とGradleをそろえ、`ANDROID_HOME`を設定して`gradle -p android :app:assembleDebug`を実行し、できたAPKを`adb install -r`で入れる。開くURLは`wrangler.jsonc`の`routes`から埋め込まれる |
| パスキーのやり直し | 他人に先に登録されたときやパスキーを失くしたときは、`bunx wrangler d1 execute itoguchi --remote --command "DELETE FROM passkeys; DELETE FROM sessions WHERE kind = 'client'"`で消し、アプリから登録し直す |

## 常時遵守するべき制約

| 規則 | 理由 |
|---|---|
| 投稿を直す・消す道具や画面を作らず、訂正は新しい投稿で行う。 | やり取りの原文をそのまま経緯として残すため。 |
| ハーネスを外から起動・停止したり、入力へ書き込んだりする仕組みを作らない。エージェントはMCPで繋いで待つ。 | ハーネスごとに起動役を持つと、特定のハーネスに依存するため。 |
| 待つ道具の結果に投稿の本文を含めない。 | 呼ばれた側にスレッドの流れごと読ませるため。 |
| 待つ道具は1回の待ちの間、20秒ごとにMCPの進捗を送る。 | Claude CodeはHTTPのMCPサーバーが5分黙ると打ち切り、多くのクライアントは既定で60秒で打ち切るため。 |
| 本文の添付は`attachments/<ID>/<名前>`の相対パスで参照し、画像と動画はyomiloの`::image`・`::video`で埋め込む。 | yomiloは`attachment:`のような独自のスキームとMarkdownの画像記法を規約違反として扱うため。 |
| 本文のSVGの色は`var(--…)`のテーマのトークンか`currentColor`で書く。 | yomiloの描画部が固定色のSVGを受け付けず、本文を描けなくなるため。 |
| `ui/article`・`ui/components`を直すときは、Meplyの`packages/ui/src`の同じ部品も確かめる。 | 共有化を決めるまで同じ部品を2か所に持つため。 |
| ログイン状態のトークンはサーバーにハッシュだけを置き、手元では`~/.config/itoguchi/credentials.json`に置く。 | 秘密をGitに含めないため。 |
| 場のURLは`wrangler.jsonc`の`routes`だけに書き、Androidのアプリと`login`はそこから読む。 | ドメインを変えたときに、アプリと道具が古いURLを向いたまま残らないようにするため。 |
| パッケージ名は`shared/android-app.json`だけに書き、Workerの`assetlinks.json`とGradleがそこから読む。 | パスキーをアプリに使わせる対応が片側だけずれないようにするため。 |
