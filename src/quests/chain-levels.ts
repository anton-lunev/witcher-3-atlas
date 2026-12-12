interface ChainQuest<Id> {
  readonly id: Id;
  readonly level: number | undefined;
  readonly after: ReadonlyArray<Id>;
}

// A quest without a level takes its nearest predecessor's, else its nearest successor's, passed on
// along the chain (docs/ui.md §6.13, Journal order); links to quests not given are left out.
export function chainLevels<Id>(quests: ReadonlyArray<ChainQuest<Id>>): ReadonlyMap<Id, number> {
  return questChain(quests).levels;
}

export function questChain<Id>(quests: ReadonlyArray<ChainQuest<Id>>) {
  const given = new Set(quests.map(({ id }) => id));
  const predecessors = new Map<Id, ReadonlyArray<Id>>();
  const successors = new Map<Id, Array<Id>>();
  for (const { id, after } of quests) {
    const before = after.filter((other) => given.has(other));
    predecessors.set(id, before);
    for (const other of before) successors.set(other, [...(successors.get(other) ?? []), id]);
  }
  const nearest = (
    known: ReadonlyMap<Id, number>,
    start: Id,
    linked: ReadonlyMap<Id, ReadonlyArray<Id>>,
    pick: (...levels: ReadonlyArray<number>) => number,
  ): number | undefined => {
    const seen = new Set([start]);
    for (let frontier = [start]; frontier.length > 0;) {
      const next = frontier.flatMap((id) => linked.get(id) ?? []).filter((id) => !seen.has(id));
      for (const id of next) seen.add(id);
      const found = next.flatMap((id) => known.get(id) ?? []);
      if (found.length > 0) return pick(...found);
      frontier = next;
    }
    return undefined;
  };
  let levels = new Map(
    quests.flatMap(({ id, level }) => (level === undefined ? [] : [[id, level] as const])),
  );
  for (let size = -1; size < levels.size;) {
    size = levels.size;
    const known = levels;
    const found = quests.flatMap(({ id }) => {
      if (known.has(id)) return [];
      const level =
        nearest(known, id, predecessors, Math.max) ?? nearest(known, id, successors, Math.min);
      return level === undefined ? [] : [[id, level] as const];
    });
    levels = new Map([...known, ...found]);
  }
  return { levels, predecessors, successors };
}
