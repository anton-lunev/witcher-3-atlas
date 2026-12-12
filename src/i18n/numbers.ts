function numberFormatter(options?: Intl.NumberFormatOptions) {
  const formats = new Map<string, Intl.NumberFormat>();
  return (value: number, language: string | undefined): string => {
    const key = language ?? "";
    let format = formats.get(key);
    if (format === undefined) {
      format = new Intl.NumberFormat(key === "" ? undefined : key, options);
      formats.set(key, format);
    }
    return format.format(value);
  };
}

export const formatNumber = numberFormatter();
export const formatPercent = numberFormatter({ style: "percent", maximumFractionDigits: 0 });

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
