set shell := ["bash", "-euo", "pipefail", "-c"]

# ─── Setup ───

# 依存を入れる（clone のあとに1度）
[group('Setup')]
setup:
    bun install --frozen-lockfile

# ─── Server ───

# 画面を束ねる（サーバーが public/ から配る）
[group('Server')]
build-ui:
    bun human/web/build.ts

# サーバーを起こす。設定は環境変数 ATTO_ENV_FILE（既定は ~/.config/atto/env）のファイルから読む。一覧は AGENTS.md にある
[group('Server')]
serve: build-ui
    bun --env-file="${ATTO_ENV_FILE:-$HOME/.config/atto/env}" server/src/index.ts

# 所有者のアクセスキーを作る。サーバーに渡すのはそのハッシュだけで、キーは1度しか表示しない
[group('Server')]
access-key:
    bun server/tools/access-key.ts

# 型を検査する
[group('Server')]
typecheck:
    bunx tsc -p tsconfig.json

# ─── Agents ───

# ローカルの受け口（MCP）を標準入出力で起こす。ATTO_URL・ATTO_API_KEY・ATTO_NAME・ATTO_ICON が要る（AGENTS.md）
[group('Agents')]
mcp-local:
    bun agents/mcp/local.ts

[group('Agents')]
cli *ARGS:
    bun agents/cli/index.ts {{ARGS}}

# ─── Android ───

# Androidのアプリを作る。ATTO_URL・ATTO_ACCESS_KEY_FILE・ATTO_GOOGLE_SERVICES_JSON が要る（AGENTS.md）。APKはキーを含むので配らない
[group('Android')]
android-build:
    gradle -p human/android :app:assembleDebug
