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

const percentFormats = new Map<string, Intl.NumberFormat>();

// A share from 0 to 1 as the language writes a whole percentage.
export function formatPercent(share: number, language: string | undefined): string {
  const key = language ?? "";
  let format = percentFormats.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(key === "" ? undefined : key, {
      style: "percent",
      maximumFractionDigits: 0,
    });
    percentFormats.set(key, format);
  }
  return format.format(share);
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
