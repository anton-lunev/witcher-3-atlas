// A test-only pseudo-locale: every English string accented and padded, as German, French or Russian
// run longer. Never shipped: it is not in `locales` or `SHIPPED_TABLES`.
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };

// A private-use region of English, as Android's pseudo-locales use: plurals and Intl stay English.
export const PSEUDO_LOCALE = "en-XA";

// Each accented letter is one UTF-16 unit, so the two strings line up by index.
const PLAIN = "abcdeghiklnorstuwyzABCDEGHIKLNORSTUWYZ";
const ACCENTED = "åƀçðéĝĥîķļñöŕšţûŵýžÅƁÇÐÉĜĤÎĶĻÑÖŔŠŢÛŴÝŽ";
const accent = (text: string): string =>
  text.replaceAll(/[a-z]/giu, (letter) => ACCENTED.charAt(PLAIN.indexOf(letter)) || letter);
// Placeholders and markup stay as they are, so interpolation and `Trans` still work.
const KEPT = /(\{\{[^}]+\}\}|<[^>]+>)/u;
// Russian runs 1.25 times as wide as English at the median and 1.87 at p90, the widest being short
// labels (locales plan, section 1): text grows by 40 % and by at least five characters, twice a
// five-letter word.
const GROWTH = 0.4;
const LEAST = 5;
const WORD = 5;

export function pseudo(text: string): string {
  const parts = text.split(KEPT);
  const accented = parts.map((part, at) => (at % 2 === 1 ? part : accent(part))).join("");
  const length = parts.filter((_, at) => at % 2 === 0).join("").length;
  // The brackets count toward the growth; the rest pads in short words, so it wraps as text does.
  const pad = Math.max(LEAST, Math.round(length * GROWTH)) - 2;
  const words = Array.from({ length: Math.ceil(pad / WORD) }, (_, at) =>
    "·".repeat(Math.min(WORD, pad - at * WORD)),
  );
  return `[${[accented, ...words].join(" ")}]`;
}

type Catalogue = { readonly [key: string]: string | Catalogue };
const map = (catalogue: Catalogue): Catalogue =>
  Object.fromEntries(
    Object.entries(catalogue).map(([key, value]) => [
      key,
      typeof value === "string" ? pseudo(value) : map(value),
    ]),
  );

export const pseudoCatalogue = (): Catalogue => map(en);
