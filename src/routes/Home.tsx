import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { DEFAULT_LOCALE, entryAtom, stringsAtom, successOf } from "../data/atlas-data.ts";
import { regionName } from "../data/names.ts";

export function Home(): ReactNode {
  const { t } = useTranslation();
  const entry = useAtomValue(entryAtom);
  const strings = useAtomValue(stringsAtom(DEFAULT_LOCALE));
  const regions = successOf(entry)?.regions;
  const loadedStrings = successOf(strings);
  return (
    <>
      <p>{t("home.intro")}</p>
      {AsyncResult.isFailure(entry) ? <p>{t("home.noData")}</p> : null}
      {regions === undefined ? null : (
        <>
          <h2>{t("home.regions")}</h2>
          <ul>
            {regions.map((region) => (
              <li key={region.id}>
                <Link to="/$region" params={{ region: region.id }}>
                  {regionName(region, loadedStrings)}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
