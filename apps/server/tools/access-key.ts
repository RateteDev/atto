// アクセスキーを1つ作る。キーは1度だけ表示し、サーバーには ITOGUCHI_ACCESS_KEY_HASH としてそのハッシュだけを渡す。
import { newAccessKey, sha256 } from "@itoguchi/shared/access-key";

const key = newAccessKey();
console.log(`access key (keep it; it is not stored anywhere): ${key}`);
console.log(`ITOGUCHI_ACCESS_KEY_HASH=${sha256(key)}`);
