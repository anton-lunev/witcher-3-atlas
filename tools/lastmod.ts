import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { Schema } from "effect";

// The date each page's text last changed, by path: git-ignored beside the slug book and written
// back by each build, so a rebuild of the same data keeps every page's date.
export const LastmodBook = Schema.Record(
  Schema.String,
  Schema.Struct({ hash: Schema.String, date: Schema.String }),
);
export type LastmodBook = typeof LastmodBook.Type;

export function readLastmod(path: string): LastmodBook {
  if (!existsSync(path)) return {};
  return Schema.decodeSync(Schema.fromJsonString(LastmodBook))(readFileSync(path, "utf8"));
}

// Text only: markup and asset names change with the app, not with what a page says.
export const pageText = (html: string): string =>
  html
    .replaceAll(/<[^>]+>/gu, " ")
    .replaceAll(/\s+/gu, " ")
    .trim();

export function lastmods(previous: LastmodBook, today: string) {
  const book: Record<string, LastmodBook[string]> = {};
  const changed: Array<string> = [];
  return {
    stamp(path: string, content: string): string {
      const hash = createHash("sha256").update(content).digest("hex").slice(0, 16);
      const kept = previous[path];
      const same = kept?.hash === hash;
      if (!same) changed.push(path);
      const date = same ? kept.date : today;
      book[path] = { hash, date };
      return date;
    },
    book: (): LastmodBook => book,
    // Pages new or changed since the last build, for an IndexNow ping (docs/release.md).
    changed: (): ReadonlyArray<string> => changed,
  };
}
