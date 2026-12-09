import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_LOCALE,
  entryAtom,
  failureOf,
  regionAtom,
  stringsAtom,
  successOf,
} from "../data/atlas-data.ts";
import { regionName } from "../data/names.ts";
import { AtlasMap } from "../map/AtlasMap.tsx";
import { LayerSwitch } from "../map/LayerSwitch.tsx";
import { effectiveLayer } from "../map/region.ts";
import { cameraOf, useRegionParam, useRegionSearch } from "../state/url.ts";

export function Region(): ReactNode {
  const { t } = useTranslation();
  const id = useRegionParam();
  const result = useAtomValue(regionAtom(id));
  const entry = useAtomValue(entryAtom);
  const strings = useAtomValue(stringsAtom(DEFAULT_LOCALE));
  const { search, setSearch } = useRegionSearch();

  const region = successOf(result);
  if (region === undefined) {
    if (!AsyncResult.isFailure(result)) return <p>{t("region.loading")}</p>;
    // A defect or an interruption carries no typed error: it is a failed load too.
    // A manifest the entry lists but the host answers with 404 is a failed load too.
    if (failureOf(result)?._tag === "ManifestNotListedError") {
      return (
        <>
          <h2>{t("region.notFound")}</h2>
          <Link to="/">{t("nav.home")}</Link>
        </>
      );
    }
    return <h2>{t("region.loadFailed")}</h2>;
  }

  const listed = successOf(entry)?.regions.find((candidate) => candidate.id === id);
  const name = listed === undefined ? id : regionName(listed, successOf(strings));
  const layer = effectiveLayer(region.manifest, search.layer);

  return (
    <>
      <h2>{name}</h2>
      <LayerSwitch
        manifest={region.manifest}
        value={layer}
        onChange={(kind) => setSearch({ layer: kind }, { replace: true })}
      />
      <AtlasMap
        region={region}
        camera={cameraOf(search)}
        layer={layer}
        onCameraChange={(camera) => setSearch(camera, { replace: true })}
      />
    </>
  );
}
