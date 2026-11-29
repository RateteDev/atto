// 添付とアイコンの中身。データのディレクトリの中に、IDを名前にしたファイルとして置く。名前・種類は SQLite の attachments・participants が持つ。
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export class Files {
  constructor(private readonly dir: string) {
    mkdirSync(join(dir, "attachments"), { recursive: true, mode: 0o700 });
    mkdirSync(join(dir, "icons"), { recursive: true, mode: 0o700 });
  }

  /** IDはサーバーが作るが、URLから届く値でも呼ばれるので、ディレクトリの外を指せない形だけを通す。 */
  private path(kind: "attachments" | "icons", id: string): string {
    if (!/^(at|pt)_\w+$|^owner$/.test(id)) throw new RangeError(`not a file id: ${id}`);
    return join(this.dir, kind, id);
  }

  /** 中身を書き、書いた大きさを返す。 */
  async put(kind: "attachments" | "icons", id: string, body: ReadableStream<Uint8Array> | ArrayBuffer | null): Promise<number> {
    const path = this.path(kind, id);
    if (body instanceof ReadableStream) return Bun.write(path, new Response(body));
    return Bun.write(path, body ?? new Uint8Array());
  }

  async get(kind: "attachments" | "icons", id: string): Promise<Bun.BunFile | null> {
    const file = Bun.file(this.path(kind, id));
    return (await file.exists()) ? file : null;
  }
}
