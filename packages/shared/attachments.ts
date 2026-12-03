/** 本文が添付を指す相対パス。画面が埋め込む行と、ローカルの受け口が本文のファイルのパスから書き換える行が、同じ形を使う。 */
export const attachmentPath = (id: string, name: string) => `attachments/${id}/${encodeURIComponent(name)}`;
