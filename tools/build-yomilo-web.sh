#!/usr/bin/env bash
# yomiloのWASMの、ブラウザとWorkers向けの読み込み口（--target web）を作る。隣の ../yomilo を読む。
# 読み込み口とWASMの本体は同じ作りでないと読み込めないので、ここで両方を shared/yomilo へ置く。デモはさらにgzipして埋め込む。
# 必要なもの: rustup の wasm32-unknown-unknown ターゲット、wasm-bindgen-cli（yomiloのmise.tomlと同じ版）。
set -euo pipefail
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
yomilo="$root/../yomilo"
target="${CARGO_TARGET_DIR:-$yomilo/target}"
out="$root/ui/demo/yomilo"
(cd "$yomilo" && bash crates/yomilo-wasm/build.sh)
tmp="$(mktemp -d)"
wasm-bindgen --target web --out-dir "$tmp" --out-name yomilo_wasm "$target/wasm32-unknown-unknown/release/yomilo_wasm.wasm"
cp "$tmp/yomilo_wasm.js" "$tmp/yomilo_wasm.d.ts" "$tmp/yomilo_wasm_bg.wasm" "$root/shared/yomilo/"
{
  echo "// yomiloのWASM（ブラウザ向け）をgzipしてbase64にしたもの。tools/build-yomilo-web.sh が作る。"
  printf 'export const YOMILO_WASM_GZ_BASE64 = "%s";\n' "$(gzip -9 -c "$tmp/yomilo_wasm_bg.wasm" | base64 -w0)"
} > "$out/wasm-gz.ts"
rm -rf "$tmp"
