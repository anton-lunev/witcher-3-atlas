import { type Cr2wChunk, type Resource, readResource } from "./cr2w.ts";
import type { Game, GameResource } from "./game.ts";
import { chunkFields } from "./stored-fields.ts";

/** One parsed `.w2quest` or `.w2phase` file. */
interface GraphFile {
  readonly bundle: string;
  readonly resource: Resource;
}

/** A block of a graph file, keyed `<depot path>#<chunk>`. */
interface GraphBlock {
  readonly key: string;
  readonly file: GraphFile;
  readonly chunk: Cr2wChunk;
}

/**
 * A connection between two blocks; `socket` is the input socket of the target. A connection into
 * a graph that several phase blocks play names the phase block it enters by (`enter`), and one out
 * of it the phase block it returns to (`exit`): `nextPlaces` and `previousPlaces` match the two.
 */
interface GraphEdge {
  readonly from: string;
  readonly to: string;
  readonly socket: string;
  readonly enter?: string;
  readonly exit?: string;
}

/** A block a walk is at, and the phase blocks that entered the shared graphs it is inside, innermost last. */
export interface GraphPlace {
  readonly key: string;
  readonly callers: ReadonlyArray<string>;
}

export const placeId = ({ key, callers }: GraphPlace): string => [key, ...callers].join(" ");

// A walk that starts inside a shared graph does not know its caller, so it may return to any.
function returned(
  callers: ReadonlyArray<string>,
  caller: string,
): ReadonlyArray<string> | undefined {
  if (callers.length === 0) return callers;
  return callers.at(-1) === caller ? callers.slice(0, -1) : undefined;
}

function entered(
  callers: ReadonlyArray<string>,
  caller: string,
): ReadonlyArray<string> | undefined {
  return callers.includes(caller) ? undefined : [...callers, caller];
}

/** The places one connection on from `place`: a shared graph returns only to the phase block that entered it. */
export function nextPlaces(graphs: QuestGraphs, place: GraphPlace): ReadonlyArray<GraphPlace> {
  return graphs.next(place.key).flatMap(({ to, enter, exit }) => {
    const out = exit === undefined ? place.callers : returned(place.callers, exit);
    const callers = out === undefined || enter === undefined ? out : entered(out, enter);
    return callers === undefined ? [] : [{ key: to, callers }];
  });
}

/** The places one connection back from `place`, matched as in `nextPlaces`. */
export function previousPlaces(graphs: QuestGraphs, place: GraphPlace): ReadonlyArray<GraphPlace> {
  return graphs.previous(place.key).flatMap(({ from, enter, exit }) => {
    const back = enter === undefined ? place.callers : returned(place.callers, enter);
    const callers = back === undefined || exit === undefined ? back : entered(back, exit);
    return callers === undefined ? [] : [{ key: from, callers }];
  });
}

/** Every quest graph file of the game, and its connections joined across phase blocks. */
export interface QuestGraphs {
  /** By depot path, in the order the game lists them, without test and review graphs (`TEST_GRAPH`). */
  readonly files: ReadonlyMap<string, GraphFile>;
  readonly block: (key: string) => GraphBlock | undefined;
  readonly next: (key: string) => ReadonlyArray<GraphEdge>;
  readonly previous: (key: string) => ReadonlyArray<GraphEdge>;
  /** The phase blocks, in any file, that play the graph `file` holds at its top. */
  readonly playedBy: (file: string) => ReadonlyArray<string>;
}

export function questFiles(game: Game): ReadonlyArray<GameResource> {
  return [...game.list(".w2quest"), ...game.list(".w2phase")];
}

export const SCRIPT_BLOCK = "CQuestScriptBlock";
export const QUEST_GRAPH = "CQuestGraph";
export const PHASE_BLOCK = "CQuestPhaseBlock";
const INPUT_BLOCK = "CQuestPhaseInputBlock";
const OUTPUT_BLOCK = "CQuestPhaseOutputBlock";

export const blockKey = (file: string, chunk: number): string => `${file}#${chunk}`;

/** The innermost `CQuestGraph` that holds `chunk`, by `parent`; -1 for none. */
export function graphOf(resource: Resource, chunk: Cr2wChunk): number {
  const seen = new Set<number>();
  for (let parent = resource.chunks[chunk.parent]; parent !== undefined;) {
    if (seen.has(parent.index)) return -1;
    seen.add(parent.index);
    if (parent.className === QUEST_GRAPH) return parent.index;
    parent = resource.chunks[parent.parent];
  }
  return -1;
}

/** The graph a `.w2quest` or `.w2phase` file holds at its top: the first `CQuestGraph` with no graph above it. */
export function topGraph(resource: Resource): number | undefined {
  return resource.chunks.find(
    (chunk) => chunk.className === QUEST_GRAPH && graphOf(resource, chunk) === -1,
  )?.index;
}

/** The socket an input or output block of a played graph stands for: its `socketID`, else the default. */
const socketOf = (file: GraphFile, chunk: Cr2wChunk, fallback: string): string =>
  chunkFields(file.resource, chunk).string("socketID") ?? fallback;

/**
 * A test or review graph's name: under a `test` or `testing` folder, or a `test` or `review` word
 * in the file name (`mq6002_test`, `part1_review`, `th700_red_wolf/test/*`). Such a graph is left
 * out unless a graph that is kept plays it, as the game's own phases play `q102_chicken_test`.
 */
const TEST_GRAPH = /(?:^|\/)test(?:ing)?\/|(?:^|[/_])(?:test|review)(?:[_.]|$)/;

/** `files` without the test and review graphs no kept graph plays (`TEST_GRAPH`). */
function withoutTestGraphs(files: ReadonlyMap<string, GraphFile>): Map<string, GraphFile> {
  const players = new Map<string, Array<string>>();
  for (const [path, file] of files) {
    for (const chunk of file.resource.chunks) {
      if (chunk.className !== PHASE_BLOCK) continue;
      const imported = chunkFields(file.resource, chunk).importPath("phase");
      if (imported !== undefined) players.set(imported, [...(players.get(imported) ?? []), path]);
    }
  }
  const kept = new Set([...files.keys()].filter((path) => !TEST_GRAPH.test(path)));
  for (let grew = true; grew;) {
    grew = false;
    for (const path of files.keys()) {
      if (!kept.has(path) && (players.get(path) ?? []).some((player) => kept.has(player))) {
        kept.add(path);
        grew = true;
      }
    }
  }
  return new Map([...files].filter(([path]) => kept.has(path)));
}

/**
 * Parses every quest graph file once and joins their connections: each
 * block's `cachedConnections`, and through a phase block that plays a graph
 * (embedded or imported) a link from each block leading into the phase block
 * to the played graph's input block of that socket (`socketID`, by default
 * `In`), and from each output block (by default `Out`) to the blocks the phase
 * block's socket of that name leads to. A phase block that plays a graph keeps
 * no links of its own to its successors: they are reached only through its graph.
 * A file that several phase blocks play (`empty_phase.w2phase`) joins every
 * caller to every caller's successors; its connections carry the caller, so a
 * walk by `nextPlaces` returns only to the block that entered it.
 */
export function readQuestGraphs(game: Game): QuestGraphs {
  const parsed = new Map<string, GraphFile>();
  for (const { bundle, entry } of questFiles(game)) {
    parsed.set(entry.path, { bundle, resource: readResource(game, entry.path) });
  }
  const files = withoutTestGraphs(parsed);
  const blocks = new Map<string, GraphBlock>();
  const register = (path: string, file: GraphFile, chunk: Cr2wChunk): string => {
    const key = blockKey(path, chunk.index);
    if (!blocks.has(key)) blocks.set(key, { key, file, chunk });
    return key;
  };
  interface Link {
    readonly from: string;
    readonly to: string;
    readonly socket: string;
    readonly out: string;
  }
  const links: Array<Link> = [];
  const played = new Map<string, { file: GraphFile; graph: number }>();
  const playedBy = new Map<string, Array<string>>();
  for (const [path, file] of files) {
    for (const chunk of file.resource.chunks) {
      const fields = chunkFields(file.resource, chunk);
      const connections = fields.records("cachedConnections");
      if (connections.length > 0 || chunk.className === OUTPUT_BLOCK) register(path, file, chunk);
      for (const connection of connections) {
        const out = connection.string("socketId") ?? "";
        for (const target of connection.records("blocks")) {
          const to = target.chunk("ock");
          const toChunk = to === undefined ? undefined : file.resource.chunks[to];
          if (toChunk === undefined) continue;
          links.push({
            from: blockKey(path, chunk.index),
            to: register(path, file, toChunk),
            socket: target.string("putName") ?? "",
            out,
          });
        }
      }
      if (chunk.className !== PHASE_BLOCK) continue;
      const embedded = fields.chunk("embeddedGraph");
      const imported = fields.importPath("phase");
      const target = embedded === undefined && imported !== undefined ? files.get(imported) : file;
      const graph =
        embedded !== undefined
          ? embedded
          : target === undefined || imported === undefined
            ? -1
            : (topGraph(target.resource) ?? -1);
      if (target === undefined || graph === -1) continue;
      const key = register(path, file, chunk);
      played.set(key, { file: target, graph });
      if (embedded === undefined && imported !== undefined) {
        playedBy.set(imported, [...(playedBy.get(imported) ?? []), key]);
      }
    }
  }
  const ends = new Map<string, ReadonlyArray<{ key: string; socket: string }>>();
  const endsOf = (
    { file, graph }: { file: GraphFile; graph: number },
    className: string,
    fallback: string,
  ): ReadonlyArray<{ key: string; socket: string }> => {
    const path = file.resource.file;
    const id = `${path}#${graph}#${className}`;
    let found = ends.get(id);
    if (found === undefined) {
      found = file.resource.chunks
        .filter((chunk) => chunk.className === className && graphOf(file.resource, chunk) === graph)
        .map((chunk) => ({
          key: register(path, file, chunk),
          socket: socketOf(file, chunk, fallback),
        }));
      ends.set(id, found);
    }
    return found;
  };
  const next = new Map<string, Array<GraphEdge>>();
  const previous = new Map<string, Array<GraphEdge>>();
  const shared = (key: string): boolean => {
    const graph = played.get(key);
    return (
      graph !== undefined &&
      graph.file !== blocks.get(key)?.file &&
      (playedBy.get(graph.file.resource.file)?.length ?? 0) > 1
    );
  };
  const add = (edge: GraphEdge): void => {
    for (const [map, key] of [
      [next, edge.from],
      [previous, edge.to],
    ] as const) {
      const list = map.get(key);
      if (list === undefined) map.set(key, [edge]);
      else list.push(edge);
    }
    const into = played.get(edge.to);
    if (into === undefined) return;
    for (const input of endsOf(into, INPUT_BLOCK, "In")) {
      if (input.socket !== edge.socket) continue;
      add({
        from: edge.from,
        to: input.key,
        socket: edge.socket,
        ...(edge.exit === undefined ? {} : { exit: edge.exit }),
        ...(shared(edge.to) ? { enter: edge.to } : {}),
      });
    }
  };
  const fromPlayed = new Map<string, Array<Link>>();
  for (const link of links) {
    if (!played.has(link.from)) add(link);
    else fromPlayed.set(link.from, [...(fromPlayed.get(link.from) ?? []), link]);
  }
  for (const [key, graph] of played) {
    const outgoing = fromPlayed.get(key) ?? [];
    const exit = shared(key) ? { exit: key } : {};
    for (const output of endsOf(graph, OUTPUT_BLOCK, "Out")) {
      for (const link of outgoing) {
        if (link.out === output.socket)
          add({ from: output.key, to: link.to, socket: link.socket, ...exit });
      }
    }
  }
  return {
    files,
    block: (key) => blocks.get(key),
    next: (key) => next.get(key) ?? [],
    previous: (key) => previous.get(key) ?? [],
    playedBy: (file) => playedBy.get(file) ?? [],
  };
}
