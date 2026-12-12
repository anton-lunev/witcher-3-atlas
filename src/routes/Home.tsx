import { useAtomValue } from "@effect/atom-react";
import { useRegionIntent } from "../ui/prepare.ts";
import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  activeLocaleAtom,
  entryAtom,
  isSettledFailure,
  stringsAtom,
  successOf,
  useDataAtom,
  worldViewAtom,
} from "../data/atlas-data.ts";
import { regionName } from "../data/names.ts";
import { seedAtom } from "../seo/page-atoms.ts";
import { PAGE_GUTTER, PAGE_HEADING, QUIET_TEXT, TEXT_BUTTON } from "../ui/classes.ts";
import { MessagePanel } from "../ui/MessagePanel.tsx";
import { WorldView } from "../ui/WorldView.tsx";

export function Home(): ReactNode {
  const { t } = useTranslation();
  const intent = useRegionIntent();
  const entry = useDataAtom(entryAtom);
  const strings = useDataAtom(stringsAtom(useAtomValue(activeLocaleAtom)));
  const worldView = useDataAtom(worldViewAtom);
  // The prerendered page's data, until the app's own files load (src/seo/entry-server.tsx).
  const seed = useAtomValue(seedAtom).home;
  const loadedEntry = successOf(entry) ?? seed?.entry;
  const regions = loadedEntry?.regions;
  const loadedStrings = successOf(strings) ?? seed?.strings;
  const world = successOf(worldView) ?? seed?.world;
  const failed = isSettledFailure(entry);
  if (
    regions !== undefined &&
    world?.hubs.some((hub) => regions.some((region) => region.id === hub.region))
  ) {
    return <WorldView file={world} regions={regions} strings={loadedStrings} />;
  }
  // Nothing until the page knows which of its two forms it shows, so neither flashes.
  if (
    (loadedEntry === undefined && !failed) ||
    (loadedEntry?.worldView !== undefined && world === undefined && !isSettledFailure(worldView))
  ) {
    return null;
  }
  // Without the game's world view the regions are a list.
  return (
    <div className={`${PAGE_GUTTER} flex flex-col items-start gap-5`}>
      <p className={QUIET_TEXT}>{t("home.intro")}</p>
      {failed ? (
        <MessagePanel>
          <p>{t("home.noData")}</p>
        </MessagePanel>
      ) : null}
      {regions === undefined ? null : (
        <>
          <h2 className={PAGE_HEADING}>{t("home.regions")}</h2>
          <ul className="flex flex-col items-start gap-2.5">
            {regions.map((region) => (
              <li key={region.id}>
                <Button
                  render={
                    <Link to="/$region" {...intent(region.id)} params={{ region: region.id }} />
                  }
                  className={TEXT_BUTTON}
                >
                  {regionName(region, loadedStrings)}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
