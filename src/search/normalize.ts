const SPECIAL: Readonly<Record<string, string>> = {
  ł: "l",
  ø: "o",
  đ: "d",
  ß: "ss",
  ı: "i",
  æ: "ae",
  œ: "oe",
  ð: "d",
  þ: "th",
  ґ: "г",
};
const KEPT_MARKS = new Set(["゙", "゚"]); // Japanese voicing marks: ガ must not become カ
export const CJK = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}]/u;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, (mark) => (KEPT_MARKS.has(mark) ? mark : ""))
    .toLowerCase()
    .replace(/[łøđßıæœðþґ]/g, (letter) => SPECIAL[letter] ?? letter);
}

export function tokenize(text: string): ReadonlyArray<string> {
  const tokens: Array<string> = [];
  for (const word of text.normalize("NFKC").split(/[^\p{L}\p{N}\p{M}]+/u)) {
    if (word === "") continue;
    if (CJK.test(word)) {
      for (const { segment } of graphemes.segment(word)) tokens.push(segment);
    } else tokens.push(word);
  }
  return tokens;
}
