#!/usr/bin/env bash
set -Eeuo pipefail

main() {
fail() { echo "中止: $*" >&2; exit 1; }

servers=()
for pid in $(pgrep -f 'src/index\.ts' || true); do
  [ "$(basename "$(readlink "/proc/$pid/exe" || true)")" = bun ] || continue
  cwd=$(readlink "/proc/$pid/cwd" || true)
  [ -f "$cwd/mcp/local.ts" ] && [ -f "$cwd/shared/mentions.ts" ] && servers+=("$pid")
done
[ "${#servers[@]}" -eq 1 ] || fail "動いている糸口のサーバーが1つに決まりません（${#servers[@]}個）。サーバーを動かした状態で実行してください。"
pid=${servers[0]}
repo=$(readlink "/proc/$pid/cwd")
bun=$(readlink "/proc/$pid/exe")
unit=${1:-$(sed -n 's#^0::.*/\([^/]*\.service\)$#\1#p' "/proc/$pid/cgroup")}
[ -n "$unit" ] && [[ $unit != user@* ]] || fail "systemd のユニット名が分かりません。「bash -s -- ユニット名」の形で指定してください。"
systemctl --user is-active --quiet "$unit" || fail "$unit はユーザーユニットとして動いていません。"

mapfile -d '' server_env < "/proc/$pid/environ"
env_file=$(tr '\0' '\n' < "/proc/$pid/cmdline" | sed -n 's/^--env-file=//p' | head -n 1)
setting() {
  (cd "$repo" && env -i "${server_env[@]}" "$bun" ${env_file:+--env-file="$env_file"} -e "process.stdout.write(process.env.$1 ?? '')")
}
data=$(setting ITOGUCHI_DATA_DIR)
port=$(setting PORT)
[ -n "$data" ] && [ -n "$port" ] || fail "ITOGUCHI_DATA_DIR か PORT が読めません。"
data=$(cd "$repo" && realpath "$data")
[ -f "$data/itoguchi.sqlite" ] || fail "$data/itoguchi.sqlite がありません。"
switched=$("$bun" -e 'const { Database } = require("bun:sqlite"); const db = new Database(process.argv[1]); process.stdout.write(String(db.query("SELECT 1 FROM pragma_table_info(\x27posts\x27) WHERE name = \x27id\x27").get() !== null))' "$data/itoguchi.sqlite")
[ "$switched" = false ] || fail "このデータは切り替え済みです。"

cd "$repo"
[ "$(git branch --show-current)" = main ] || fail "$repo が main ではありません。"
git diff --quiet && git diff --cached --quiet || fail "$repo に未コミットの変更があります。"
old=$(git rev-parse HEAD)

echo "リポジトリ: $repo"
echo "データ: $data"
echo "ユニット: $unit"

backup="$data.before-switch-$(date +%Y%m%d%H%M%S)"
stopped=false
restore() {
  trap - ERR
  echo "失敗したので、切り替え前の状態へ戻します。" >&2
  if [ "$stopped" = true ]; then
    systemctl --user stop "$unit" || true
    if [ -d "$backup" ]; then
      [ -d "$data" ] && mv "$data" "$backup.failed"
      mv "$backup" "$data"
    fi
  fi
  git reset --quiet --hard "$old"
  [ "$stopped" = true ] && systemctl --user start "$unit"
  exit 1
}
trap restore ERR

git pull --quiet --ff-only origin main
[ -f migrations/0001_schema.sql ] || { echo "新しい版が main にありません。" >&2; false; }
"$bun" install --frozen-lockfile > /dev/null

systemctl --user stop "$unit"
stopped=true
mv "$data" "$backup"
mkdir -m 700 "$data"

"$bun" -e '
const [repo, data, backup] = process.argv.slice(1);
const { openDatabase, migrate } = await import(`${repo}/src/sqlite.ts`);
const db = openDatabase(`${data}/itoguchi.sqlite`);
migrate(db, `${repo}/migrations`);
db.query("ATTACH DATABASE ? AS old").run(`${backup}/itoguchi.sqlite`);
db.transaction(() => {
  db.exec("DELETE FROM participants");
  db.exec("INSERT INTO participants (id, kind, name, icon_sha256, icon_mime, created_at) SELECT id, kind, name, icon_sha256, icon_mime, created_at FROM old.participants");
  db.exec("INSERT INTO api_keys (id, token_hash, label, created_at, last_used_at) SELECT id, token_hash, label, created_at, last_used_at FROM old.api_keys");
  db.exec("INSERT INTO devices (token, created_at) SELECT token, created_at FROM old.devices");
})();
const count = (table) => db.query(`SELECT count(*) AS n FROM ${table}`).get().n;
console.log(`引き継ぎ: 参加者 ${count("participants")}、APIキー ${count("api_keys")}、通知先 ${count("devices")}`);
db.close();
' "$repo" "$data" "$backup"
if [ -d "$backup/icons" ]; then cp -a "$backup/icons" "$data/icons"; fi

systemctl --user start "$unit"
code=000
for _ in $(seq 1 90); do
  code=$(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/api/me" || true)
  [ "$code" = 401 ] && break
  sleep 1
done
[ "$code" = 401 ] && systemctl --user is-active --quiet "$unit" || { echo "サーバーが起動しません。journalctl --user -u $unit で確認してください。" >&2; false; }

trap - ERR
echo "切り替えが終わりました。"
echo "切り替え前のデータは $backup に残っています。不要になったら消してください。"
}

main "$@" < /dev/null
