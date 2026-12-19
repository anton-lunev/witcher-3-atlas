import { Link, Outlet, useLocation } from "@tanstack/react-router";
import { Button } from "../components/ui/button.tsx";
import { useEffect, type PointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { usePage } from "../seo/page-atoms.ts";
import type { SeoPage } from "../seo/page-data.ts";
import { headTags } from "../seo/page-html.ts";
import { publicPath } from "../seo/site-rewrite.ts";
import { Attribution } from "../ui/Attribution.tsx";
import { QUIET_TEXT } from "../ui/classes.ts";
import { GameUiProvider } from "../ui/gameUi.tsx";
import { useHydrated } from "../ui/hydrated.ts";
import { MessagePanel } from "../ui/MessagePanel.tsx";

// The tags a page's own head carries (src/seo/page-html.ts): a page the app opens in place gets
// its own, and leaves without them.
const PAGE_TAGS =
  'link[rel="canonical"],link[hreflang],meta[name="description"],meta[name="robots"],meta[property^="og:"],meta[name^="twitter:"],script[type="application/ld+json"]';

// `ownTitle`: the page sets the document's title too; a region page retitles it with the selection.
function usePageHead(page: SeoPage | undefined, ownTitle: boolean): void {
  const { t } = useTranslation();
  const app = t("app.title");
  useEffect(() => {
    if (page === undefined) return;
    const origin =
      document.querySelector<HTMLMetaElement>('meta[name="atlas-site"]')?.dataset["origin"] ??
      location.origin;
    const canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical?.href !== origin + page.path) {
      for (const tag of document.head.querySelectorAll(PAGE_TAGS)) tag.remove();
      const template = document.createElement("template");
      template.innerHTML = headTags(page, origin);
      // The title is the document's own; region pages retitle it as the selection changes.
      template.content.querySelector("title")?.remove();
      document.head.append(template.content);
    }
    if (ownTitle) document.title = page.head.title;
    return () => {
      for (const tag of document.head.querySelectorAll(PAGE_TAGS)) tag.remove();
      if (ownTitle) document.title = app;
    };
  }, [page, app, ownTitle]);
}

function pressTarget(target: Element): Element | null {
  const direct = target.closest(
    'button:enabled, a[href], [role="option"], [role="menuitem"], [role="menuitemradio"]',
  );
  if (direct !== null) return direct;
  const control = target.closest("label")?.control;
  return control?.matches(
    'button:enabled[role="checkbox"]:not([aria-disabled="true"], [aria-readonly="true"])',
  )
    ? control
    : null;
}

// A quick tap can start and end between paints, before :active has drawn a single frame.
function showTouchPress(event: PointerEvent): void {
  if (event.pointerType !== "touch" || !event.isPrimary || !(event.target instanceof Element))
    return;
  const control = pressTarget(event.target);
  if (control === null) return;
  control.setAttribute("data-touch-press", "");
  requestAnimationFrame(() =>
    requestAnimationFrame(() => control.removeAttribute("data-touch-press")),
  );
}

export function Root(): ReactNode {
  const { t } = useTranslation();
  // An open entry names the page in its own top heading.
  const ownHeading = useLocation({ select: (location) => location.search.entity !== undefined });
  const hydrated = useHydrated();
  // Home and a type's index head their pages themselves, as a region's guide does until the map
  // replaces it.
  const page = usePage(useLocation({ select: publicPath }), hydrated || !ownHeading);
  usePageHead(page, page?.body?.kind !== "region");
  const ownPage =
    page?.body?.kind === "index" ||
    page?.body?.kind === "home" ||
    (page?.body !== undefined && !hydrated);
  const AppTitle = ownHeading || ownPage ? "p" : "h1";
  return (
    <GameUiProvider>
      {/* Below 64 rem the map's panels carry the attribution, and the phone's world view ends its
          list with it (docs/ui.md section 6.3). Over a region map it is fixed; any other page ends
          with it, so it never lies over content. */}
      <div
        onPointerDownCapture={showTouchPress}
        onPointerCancelCapture={({ target }) => {
          if (target instanceof Element) pressTarget(target)?.removeAttribute("data-touch-press");
        }}
        className="group/root flex min-h-dvh flex-col has-[.atlas-map]:pb-8 max-[26rem]:has-[.atlas-map]:pb-12"
      >
        <AppTitle className="sr-only">{t("app.title")}</AppTitle>
        <main className="flex-1">
          <Outlet />
        </main>
        <Attribution
          data-map-cover="bottom"
          noticeClassName="w3-glass px-1.5"
          className={`relative m-1 pointer-events-none z-26 max-w-[calc(100%-2*--spacing(1))] self-start group-has-[.atlas-map]/root:fixed group-has-[.atlas-map]/root:max-w-w3-viewport-inner group-has-[.atlas-map]/root:bottom-2.5 group-has-[.atlas-map]/root:left-2.5 group-has-[.atlas-map]/root:m-0 group-has-[.atlas-map]/root:max-lg:hidden group-has-[[data-world-list]]/root:max-sm:hidden`}
        />
      </div>
    </GameUiProvider>
  );
}

export function Pending(): ReactNode {
  const { t } = useTranslation();
  return <p className={`${QUIET_TEXT} p-2.5 text-center`}>{t("loading")}</p>;
}

export function NotFound(): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="p-2.5">
      <MessagePanel>
        <p>{t("notFound.message")}</p>
        <Button render={<Link to="/" />}>{t("nav.home")}</Button>
      </MessagePanel>
    </div>
  );
}
