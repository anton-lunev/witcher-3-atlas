import { useEffect } from "react";
import { useTranslation } from "react-i18next";

export function usePageTitle(
  parts: ReadonlyArray<string | undefined>,
  defaultTitle?: string,
  // False while something over the page, such as an open entry, names the document.
  enabled = true,
): void {
  const { t } = useTranslation();
  const app = t("app.title");
  const place = parts
    .filter((part): part is string => part !== undefined && part !== "")
    .reduceRight<string | undefined>(
      (rest, part) => (rest === undefined ? part : t("app.titlePart", { part, rest })),
      undefined,
    );
  const title =
    defaultTitle !== undefined && parts.slice(0, -1).every((part) => part === undefined)
      ? defaultTitle
      : place === undefined
        ? app
        : t("app.pageTitle", { place, app });
  useEffect(() => {
    if (!enabled) return;
    document.title = title;
    return () => {
      document.title = app;
    };
  }, [title, app, enabled]);
}
