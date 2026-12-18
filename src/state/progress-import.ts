import { Effect, Option } from "effect";
import { decodeLabel, preserveUnread, unreadParts } from "../saves/progress.ts";
import { joinIndexAtom } from "../saves/save-store.ts";
import {
  AtlasData,
  atlasRuntime,
  readManifest,
  questsAtom,
  containersAtom,
  herbsAtom,
  featuresAtom,
  featuredContainersAtom,
  merchantsAtom,
} from "../data/atlas-data.ts";
import { gwentAtom } from "../gwent/gwent-data.ts";
import { herbRows } from "../data/catalog.ts";
import {
  containerProgressKey,
  featureProgressKey,
  gwentProgressKey,
  importProgress,
  objectiveProgressKey,
  questProgressKey,
  type Progress,
} from "./progress-model.ts";

export const validateImportAtom = atlasRuntime.fn<Progress & { readonly save?: unknown }>()(
  Effect.fnUntraced(function* (file, get) {
    const read = readManifest(get.registry);
    const data = yield* AtlasData;
    const entry = yield* data.entry;
    const requested = new Set(Object.keys(file.entries));
    const known = new Set<string>();
    const regionsWithFeatures = new Set<string>();
    const regionsWithContainers = new Set<string>();
    const regionsWithHerbs = new Set<string>();
    let hasQuests = false;
    let hasCards = false;
    for (const key of requested) {
      const colon = key.indexOf(":");
      const slash = key.indexOf("/", colon + 1);
      const kind = key.slice(0, colon);
      const region = key.slice(colon + 1, slash);
      if (kind === "quest" || kind === "objective") hasQuests = true;
      if (kind === "gwent") hasCards = true;
      if (slash === -1) continue;
      if (kind === "container") regionsWithContainers.add(region);
      if (kind === "feature") {
        regionsWithFeatures.add(region);
        if (key.startsWith("/W3Herb/", slash)) regionsWithHerbs.add(region);
      }
    }
    const accept = (key: string): void => {
      if (requested.has(key)) known.add(key);
    };
    if (hasCards && entry.gwent !== undefined) {
      const gwent = yield* read(gwentAtom);
      for (const card of gwent?.cards ?? []) accept(gwentProgressKey(card.id));
    }
    if (requested.size > 0) {
      yield* Effect.forEach(
        entry.regions,
        ({ id }) =>
          Effect.gen(function* () {
            const [features, quests, featured, containers, herbs, merchants] = yield* Effect.all(
              [
                regionsWithFeatures.has(id) ? read(featuresAtom(id)) : Effect.undefined,
                hasQuests ? read(questsAtom(id)) : Effect.undefined,
                regionsWithContainers.has(id) ? read(featuredContainersAtom(id)) : Effect.undefined,
                regionsWithContainers.has(id) ? read(containersAtom(id)) : Effect.undefined,
                regionsWithHerbs.has(id) ? read(herbsAtom(id)) : Effect.undefined,
                regionsWithFeatures.has(id) ? read(merchantsAtom(id)) : Effect.undefined,
              ],
              { concurrency: "unbounded" },
            );
            for (const item of features?.features ?? []) accept(featureProgressKey(item.id));
            for (const quest of quests?.quests ?? []) {
              accept(questProgressKey(quest.id));
              for (const objective of quest.objectives) accept(objectiveProgressKey(objective.id));
            }
            for (const item of containers?.containers ?? featured?.containers ?? []) {
              accept(containerProgressKey(item.id));
            }
            for (const id of herbRows(herbs).byId.keys()) accept(featureProgressKey(id));
            for (const item of merchants?.merchants ?? []) accept(featureProgressKey(item.id));
          }),
        { concurrency: 2, discard: true },
      );
    }
    const label = Option.getOrUndefined(decodeLabel(file.save));
    const unread = label && unreadParts({ label });
    const index =
      unread && (unread.has("mapPins") || unread.has("containers") || unread.has("facts"))
        ? yield* get.result(joinIndexAtom)
        : undefined;
    return {
      ...importProgress(file, known),
      index,
      preserve: unread?.size ? preserveUnread(unread, index) : undefined,
    };
  }),
);
