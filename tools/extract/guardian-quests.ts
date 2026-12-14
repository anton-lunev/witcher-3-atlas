// The journal quest a guardian's quest condition names (docs/data-sources.md, Monsters, Guarded
// Treasure): the one journal of the code, else the one among them whose own graph files hide the
// guardian's layer or set its fact.
import type { StringId } from "../../src/data/schema.ts";
import { readResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { decodeQuestId } from "./ids.ts";
import type { GuardClaim, QuestOfClaim } from "./monsters.ts";
import { questFiles } from "./quest-graph.ts";
import { type QuestJournal, journalsByCode } from "./quest-items.ts";
import { ownQuestAttribution, questCode } from "./quest-starts.ts";
import { chunkFields } from "./stored-fields.ts";

const LAYERS_HIDER = "CQuestLayersHiderBlock";
const FACT_SETTER = "CQuestFactsDBChangingBlock";

interface CodeGraphs {
  // A layer group the graphs hide (`quests/sq108_master_blacksmith/griffon_nest`) and its quests.
  readonly hides: ReadonlyArray<{ readonly group: string; readonly quests: ReadonlySet<string> }>;
  readonly sets: ReadonlyMap<string, ReadonlySet<string>>;
}

function readCodeGraphs(game: Game, code: string, guids: ReadonlySet<string>): CodeGraphs {
  const hides: Array<CodeGraphs["hides"][number]> = [];
  const sets = new Map<string, Set<string>>();
  for (const { entry } of questFiles(game)) {
    if (!entry.path.split("/").some((part) => questCode(part) === code)) continue;
    const resource = readResource(game, entry.path);
    let questOf: ReturnType<typeof ownQuestAttribution> | undefined;
    for (const chunk of resource.chunks) {
      if (chunk.className !== LAYERS_HIDER && chunk.className !== FACT_SETTER) continue;
      questOf ??= ownQuestAttribution(resource, guids);
      const quests = questOf(chunk) ?? new Set<string>();
      const fields = chunkFields(resource, chunk);
      if (chunk.className === LAYERS_HIDER) {
        for (const group of fields.strings("layersToHide") ?? []) {
          hides.push({ group: group.replaceAll("\\", "/").toLowerCase(), quests });
        }
        continue;
      }
      const fact = fields.string("factID");
      if (fact === undefined) continue;
      const list = sets.get(fact) ?? new Set<string>();
      sets.set(fact, list);
      for (const quest of quests) list.add(quest);
    }
  }
  return { hides, sets };
}

export function guardianQuestReader(
  game: Game,
  journals: ReadonlyArray<QuestJournal & { readonly titleStringId: number | undefined }>,
  markString: (id: number) => StringId | undefined,
): QuestOfClaim {
  const byCode = journalsByCode(journals);
  const titles = new Map(journals.map((journal) => [journal.guid, journal.titleStringId]));
  const guids = new Set(journals.map((journal) => journal.guid));
  const graphs = new Map<string, CodeGraphs>();
  const graphsOf = (code: string): CodeGraphs => {
    const cached = graphs.get(code) ?? readCodeGraphs(game, code, guids);
    graphs.set(code, cached);
    return cached;
  };
  const named = ({ code, when, names }: GuardClaim): ReadonlySet<string> => {
    const { hides, sets } = graphsOf(code);
    return new Set(
      names.flatMap((name) =>
        when === "during"
          ? hides
              .filter(({ group }) => name.toLowerCase().includes(`/${group}/`))
              .flatMap(({ quests }) => [...quests])
          : [...(sets.get(name) ?? [])],
      ),
    );
  };
  return (claim) => {
    const journalsOfCode = byCode.get(claim.code) ?? [];
    const narrowed =
      journalsOfCode.length > 1
        ? journalsOfCode.filter((guid) => named(claim).has(guid))
        : journalsOfCode;
    const [guid, ...others] = narrowed;
    const title = guid === undefined ? undefined : titles.get(guid);
    const titleStringId = others.length > 0 || title === undefined ? undefined : markString(title);
    return guid === undefined || titleStringId === undefined
      ? undefined
      : { quest: decodeQuestId(guid), titleStringId };
  };
}
