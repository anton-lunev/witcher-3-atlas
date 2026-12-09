const formats = new Map<string, Intl.NumberFormat>();

/**
 * `value` in the digits of `language`, the runtime's default when it is undefined or empty. Each
 * language's format is made once and kept.
 */
export function formatNumber(value: number, language: string | undefined): string {
  const key = language ?? "";
  let format = formats.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(key === "" ? undefined : key);
    formats.set(key, format);
  }
  return format.format(value);
}
