export const MAX_TITLE_LENGTH = 100;

export const firstLine = (body: string | null): string =>
  body
    ?.split("\n")
    .map((l) => l.trim())
    .find((l) => l && !/^:{2,3}/.test(l)) ?? "";
