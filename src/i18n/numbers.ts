const formats = new Map<string, Intl.NumberFormat>();

export function formatNumber(value: number, language: string | undefined): string {
  const key = language ?? "";
  let format = formats.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(key === "" ? undefined : key);
    formats.set(key, format);
  }
  return format.format(value);
}

const listFormats = new Map<string, Intl.ListFormat>();

export function formatList(
  items: ReadonlyArray<string>,
  language: string | undefined,
  type: Intl.ListFormatType = "conjunction",
): string {
  const key = `${language ?? ""}|${type}`;
  let format = listFormats.get(key);
  if (format === undefined) {
    format = new Intl.ListFormat(language === "" ? undefined : language, { type });
    listFormats.set(key, format);
  }
  return format.format(items);
}
