import { Link } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_LOCALE,
  entryAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { regionName } from "../data/names.ts";
import { QUIET_TEXT, TEXT_BUTTON } from "../ui/classes.ts";
import { MessagePanel } from "../ui/MessagePanel.tsx";

export function Home(): ReactNode {
  const { t } = useTranslation();
  const entry = useDataAtom(entryAtom);
  const strings = useDataAtom(stringsAtom(DEFAULT_LOCALE));
  const regions = successOf(entry)?.regions;
  const loadedStrings = successOf(strings);
  // A failure that is being asked for again is a load in progress, not a failure to show.
  const failed = AsyncResult.isFailure(entry) && !entry.waiting;
  return (
    <div className="flex flex-col items-start gap-[20px] p-[10px] lg:px-[59.2px]">
      <p className={QUIET_TEXT}>{t("home.intro")}</p>
      {failed ? (
        <MessagePanel>
          <p>{t("home.noData")}</p>
        </MessagePanel>
      ) : null}
      {regions === undefined ? null : (
        <>
          <h2 className="text-w3-title w3-type-title">{t("home.regions")}</h2>
          <ul className="flex flex-col items-start gap-[10px]">
            {regions.map((region) => (
              <li key={region.id}>
                <Link to="/$region" params={{ region: region.id }} className={TEXT_BUTTON}>
                  {regionName(region, loadedStrings)}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
