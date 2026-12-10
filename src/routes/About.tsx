import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { entryAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import { otherKeys, shortcuts } from "../shortcuts/registry.ts";
import { HINT_LABEL, PAGE_GUTTER, PAGE_HEADING, QUIET_LINK } from "../ui/classes.ts";

const SECTION_HEADING = "text-w3-title w3-type-header";
const TEXT = "max-w-prose text-w3-body w3-type-body";

// The page loads without the hotkeys library, so it spells a chord itself: Mod is ⌘ on Apple.
function keyText(hotkey: string): string {
  const apple = /Mac|iPhone|iPad/u.test(navigator.userAgent);
  // As the shortcut list writes them: "Esc", as the library's display does.
  return hotkey.replace("Mod+", apple ? "⌘ " : "Ctrl+").replace(/^Escape$/u, "Esc");
}

function Cap(props: { readonly children: string }): ReactNode {
  return (
    <kbd
      dir="ltr"
      className="inline-flex min-w-8 justify-center rounded-w3-keycap bg-w3-keycap px-2 font-w3 text-w3-key-letter"
    >
      {props.children}
    </kbd>
  );
}

export function About(): ReactNode {
  const { t } = useTranslation();
  const build = successOf(useDataAtom(entryAtom))?.gameBuild;
  return (
    <div className={`${PAGE_GUTTER} flex flex-col items-start gap-5 pb-12`}>
      <Button render={<Link to="/" />} className={QUIET_LINK}>
        {t("nav.home")}
      </Button>
      <h2 className={PAGE_HEADING}>{t("about.heading")}</h2>
      <section aria-labelledby="about-data" className="grid gap-2">
        <h3 id="about-data" className={SECTION_HEADING}>
          {t("about.data.heading")}
        </h3>
        <p className={TEXT}>{t("about.data.source")}</p>
        {build === undefined ? null : <p className={TEXT}>{t("about.data.build", { build })}</p>}
      </section>
      <section aria-labelledby="about-filters" className="grid gap-2">
        <h3 id="about-filters" className={SECTION_HEADING}>
          {t("about.filters.heading")}
        </h3>
        <dl className={`${TEXT} grid gap-2`}>
          <dt className="text-w3-title">{t("catalog.notableContainers")}</dt>
          <dd>{t("about.filters.notable")}</dd>
          <dt className="text-w3-title">{t("filters.category.hidden")}</dt>
          <dd>{t("about.filters.hidden")}</dd>
        </dl>
      </section>
      <section aria-labelledby="about-progress" className="grid gap-2">
        <h3 id="about-progress" className={SECTION_HEADING}>
          {t("about.progress.heading")}
        </h3>
        <p className={TEXT}>{t("about.progress.stored")}</p>
        <p className={TEXT}>{t("about.progress.export")}</p>
      </section>
      <section aria-labelledby="about-shortcuts" className="grid gap-2">
        <h3 id="about-shortcuts" className={SECTION_HEADING}>
          {t("about.shortcuts.heading")}
        </h3>
        <p className={TEXT}>{t("about.shortcuts.intro")}</p>
        <dl className="grid max-w-prose grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1">
          {shortcuts.map((shortcut) => (
            <div key={shortcut.id} className="contents">
              <dt className={HINT_LABEL}>{shortcut.label(t)}</dt>
              <dd className="justify-self-end">
                <Cap>{keyText(shortcut.hotkey)}</Cap>
              </dd>
            </div>
          ))}
          {otherKeys.map((entry) => (
            <div key={entry.id} className="contents">
              <dt className={HINT_LABEL}>{entry.label(t)}</dt>
              <dd className="flex gap-1 justify-self-end">
                {entry.caps(t).map((cap) => (
                  <Cap key={cap}>{cap}</Cap>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="about-credits" className="grid gap-2">
        <h3 id="about-credits" className={SECTION_HEADING}>
          {t("about.creditsHeading")}
        </h3>
        <p className={TEXT}>{t("about.credits")}</p>
      </section>
    </div>
  );
}
