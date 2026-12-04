export const PAGE_SIZE = 50;
export type Cursor = { before?: number; after?: number; limit?: number };
export type PageEnds = { has_older: boolean; has_newer: boolean };
