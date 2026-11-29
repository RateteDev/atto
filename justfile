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
    bun build-ui.ts

# サーバーを起こす。設定は環境変数 ITOGUCHI_ENV_FILE（既定は ~/.config/itoguchi/env）のファイルから読む。一覧は AGENTS.md にある
[group('Server')]
serve: build-ui
    bun --env-file="${ITOGUCHI_ENV_FILE:-$HOME/.config/itoguchi/env}" src/index.ts

# 所有者のアクセスキーを作る。サーバーに渡すのはそのハッシュだけで、キーは1度しか表示しない
[group('Server')]
access-key:
    bun tools/access-key.ts

# 型を検査する
[group('Server')]
typecheck:
    bunx tsc -p tsconfig.typecheck.json

# ─── Agents ───

# ローカルの受け口（MCP）を標準入出力で起こす。ITOGUCHI_URL・ITOGUCHI_API_KEY・ITOGUCHI_NAME・ITOGUCHI_ICON が要る（AGENTS.md）
[group('Agents')]
mcp-local:
    bun mcp/local.ts

# ─── Android ───

# Androidのアプリを作る。ITOGUCHI_URL・ITOGUCHI_ACCESS_KEY_FILE・ITOGUCHI_GOOGLE_SERVICES_JSON が要る（AGENTS.md）。APKはキーを含むので配らない
[group('Android')]
android-build:
    gradle -p android :app:assembleDebug

# ─── Demo ───

# Artifactのデモを作る
[group('Demo')]
build-demo:
    bun tools/build-yomilo-demo.ts
    bun build-demo.ts
    python3 tools/artifact/assemble.py
