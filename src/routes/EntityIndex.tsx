import { Link, useLocation } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { usePage } from "../seo/page-atoms.ts";
import { SeoArticle } from "../seo/SeoArticle.tsx";
import { PAGE_GUTTER, QUIET_TEXT, TEXT_BUTTON } from "../ui/classes.ts";
import { usePageHead } from "./RegionRoute.tsx";

// A published type's index (src/seo/build-pages.ts, indexPage): the prerender seeds it, and the app
// reads the same page from its file when it opens the index in place.
function EntityIndex(): ReactNode {
  const { t } = useTranslation();
  const path = useLocation({ select: (location) => location.publicHref.split(/[?#]/u)[0] ?? "" });
  const page = usePage(path, true);
  usePageHead(page, true);
  return (
    <div className={`${PAGE_GUTTER} flex flex-col items-start gap-5 pb-12`}>
      <Button render={<Link to="/" />} className={TEXT_BUTTON}>
        {t("nav.home")}
      </Button>
      {page?.body === undefined ? (
        <p className={QUIET_TEXT} role="status">
          {t("loading")}
        </p>
      ) : (
        <SeoArticle body={page.body} headingLevel={1} />
      )}
    </div>
  );
}

export const BestiaryIndex = EntityIndex;
export const ItemsIndex = EntityIndex;
