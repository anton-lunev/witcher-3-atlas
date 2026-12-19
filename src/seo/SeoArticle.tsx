import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { use } from "react";
import { onIntent } from "../data/prefetch.ts";
import {
  loadItemDialog,
  loadEntry,
  prepareItem,
  prepareMonster,
  prepareRegion,
  warm,
  loadMap,
} from "../ui/prepare.ts";
import { Option, Schema } from "effect";
import { RegionId } from "../data/schema.ts";
import { siteAtom } from "./page-atoms.ts";
import { parseEntityPath } from "./site.ts";
import { regionOfPath } from "./site-rewrite.ts";
import { Button } from "@ui-sdk/react/button";
import type { MouseEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/numbers.ts";
import { distinctMonsterNames } from "../monsters/model.ts";
import { PAGE_HEADING, PANEL_GLASS, NAV_LINK } from "../ui/classes.ts";
import type { PageBody } from "./page-data.ts";

const ARTICLE = `${PANEL_GLASS} grid max-w-3xl gap-4 p-4`;
const SECTION_HEADING = "text-w3-title w3-type-header";
const TEXT = "max-w-prose text-w3-body w3-type-body";
// Under an entry: the entry's own section type (docs/ui.md section 6.30).
const DENSE = {
  heading: "text-w3-title w3-type-row",
  section: "text-w3-title w3-type-counter",
  text: "max-w-prose text-w3-body w3-type-counter",
} as const;
const CRUMB = "flex items-center gap-1 before:content-['›'] before:text-w3-sub";
const FACTS = `${TEXT} grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1`;
const LINKS = "flex flex-wrap gap-x-4 gap-y-1";

// A hub's text: a region's guide or a type's index, prerendered and rendered again by the app.
export function SeoArticle(props: {
  readonly body: PageBody;
  readonly headingLevel?: 1 | 2;
  // In a panel of the map, which frames it and is the way back: no frame, no breadcrumbs.
  readonly plain?: boolean;
  // Breadcrumbs even without the frame: under an entry, whose dialog frames it.
  readonly trail?: boolean;
  // The entry's smaller type, under an entry in its dialog.
  readonly dense?: boolean;
  readonly onFollow?: (href: string, opener: HTMLElement) => boolean;
  readonly children?: ReactNode;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { body } = props;
  // A plain click follows in the app; a modified one keeps the browser's own (new tab, download).
  const follow = (href: string) => (event: MouseEvent<HTMLElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    if (props.onFollow?.(href, event.currentTarget)) event.preventDefault();
  };
  const Heading = props.headingLevel === 2 ? "h2" : "h1";
  const Sub = props.headingLevel === 2 ? "h3" : "h2";
  const scope = body.heading;
  const dense = props.dense === true;
  const text = dense ? DENSE.text : TEXT;
  const registry = use(RegistryContext);
  const site = useAtomValue(siteAtom);
  function prepare(href: string) {
    const address = parseEntityPath(href, site);
    // A region link starts the region's data as the world view's own link does.
    const region = Schema.decodeUnknownOption(RegionId)(regionOfPath(href, site));
    if (Option.isSome(region)) prepareRegion(registry, region.value);
    if (address === undefined) return;
    warm(loadMap());
    if (address.type === "items") {
      warm(loadItemDialog());
      prepareItem(registry);
    } else {
      warm(loadEntry());
      prepareMonster(registry);
    }
  }
  return (
    <article className={props.plain === true ? "grid gap-4" : ARTICLE} data-seo-article={body.kind}>
      {(props.trail ?? props.plain !== true) === false || body.breadcrumbs.length < 2 ? null : (
        <nav aria-label={t("seo.breadcrumb.home")}>
          <ol className="flex flex-wrap items-center gap-1 text-w3-sub">
            {body.breadcrumbs.map((crumb, at) => (
              <li key={crumb.href} className={at === 0 ? "flex" : CRUMB}>
                {at === body.breadcrumbs.length - 1 ? (
                  <span aria-current="page">{crumb.text}</span>
                ) : (
                  <Button
                    className={NAV_LINK}
                    {...onIntent(() => prepare(crumb.href))}
                    render={<a href={crumb.href} />}
                    onClick={follow(crumb.href)}
                    aria-label={t("seo.follow", { text: crumb.text, scope })}
                  >
                    {crumb.text}
                  </Button>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <Heading className={dense ? DENSE.heading : PAGE_HEADING}>{body.heading}</Heading>
      {body.intro.map((line) => (
        <p key={line} className={text}>
          {line}
        </p>
      ))}
      {props.children}
      {body.facts.length === 0 ? null : (
        <dl className={FACTS}>
          {body.facts.map((fact) => (
            <div key={fact.label} className="contents">
              <dt className="text-w3-sub">{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {body.sections.map((section) => {
        const list = section.links.length > 0 || (section.names?.length ?? 0) > 0;
        if (!list && section.text === undefined) return null;
        const names = distinctMonsterNames(
          section.links.map((link) => link.text),
          (name, number) =>
            t("seo.numbered", { name, number: formatNumber(number, i18n.language) }),
        );
        return (
          <section key={section.heading} className="grid gap-2">
            <Sub className={dense ? DENSE.section : SECTION_HEADING}>{section.heading}</Sub>
            {section.text === undefined ? null : <p className={text}>{section.text}</p>}
            {list ? (
              <ul className={`${text} ${LINKS}`}>
                {section.links.map((link, at) => (
                  <li key={link.href}>
                    <Button
                      className={NAV_LINK}
                      {...onIntent(() => prepare(link.href))}
                      render={<a href={link.href} />}
                      onClick={follow(link.href)}
                      aria-label={t("seo.followSection", {
                        text: names[at] ?? link.text,
                        section: section.heading,
                        scope,
                      })}
                    >
                      {names[at]}
                    </Button>
                  </li>
                ))}
                {[...new Set(section.names)].map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}
    </article>
  );
}
