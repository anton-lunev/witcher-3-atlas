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
