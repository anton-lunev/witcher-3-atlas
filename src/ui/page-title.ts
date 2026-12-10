import { useEffect } from "react";
import { useTranslation } from "react-i18next";

export function usePageTitle(parts: ReadonlyArray<string | undefined>): void {
  const { t } = useTranslation();
  const app = t("app.title");
  const place = parts
    .filter((part): part is string => part !== undefined && part !== "")
    .reduceRight<string | undefined>(
      (rest, part) => (rest === undefined ? part : t("app.titlePart", { part, rest })),
      undefined,
    );
  const title = place === undefined ? app : t("app.pageTitle", { place, app });
  useEffect(() => {
    document.title = title;
    return () => {
      document.title = app;
    };
  }, [title, app]);
}
