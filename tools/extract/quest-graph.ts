import { type Cr2wChunk, type Resource, parseResource } from "./cr2w.ts";
import type { Game } from "./game.ts";
import { chunkFields } from "./stored-fields.ts";

/** One parsed `.w2quest` or `.w2phase` file. */
export interface GraphFile {
  readonly bundle: string;
  readonly resource: Resource;
}

/** A block of a graph file, keyed `<depot path>#<chunk>`. */
export interface GraphBlock {
  readonly key: string;
  readonly file: GraphFile;
  readonly chunk: Cr2wChunk;
}

/** A connection between two blocks; `socket` is the input socket of the target. */
export interface GraphEdge {
  readonly from: string;
  readonly to: string;
  readonly socket: string;
}

/** Every quest graph file of the game, and its connections joined across phase blocks. */
export interface QuestGraphs {
  /** By depot path, in the order the game lists them. */
  readonly files: ReadonlyMap<string, GraphFile>;
  readonly block: (key: string) => GraphBlock | undefined;
  readonly next: (key: string) => ReadonlyArray<GraphEdge>;
  readonly previous: (key: string) => ReadonlyArray<GraphEdge>;
  /** The phase blocks, in any file, that play the graph `file` holds at its top. */
  readonly playedBy: (file: string) => ReadonlyArray<string>;
}

const QUEST_GRAPH = "CQuestGraph";
const PHASE_BLOCK = "CQuestPhaseBlock";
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
function topGraph(resource: Resource): number {
  return (
    resource.chunks.find(
      (chunk) => chunk.className === QUEST_GRAPH && graphOf(resource, chunk) === -1,
    )?.index ?? -1
  );
}

/**
 * Parses every quest graph file once and joins their connections: each
 * block's `cachedConnections`, a phase block to the input blocks of the graph
 * it plays (embedded or imported), and that graph's output blocks to the
 * blocks the phase block leads to. Sockets of phase blocks are not matched.
 */
export function readQuestGraphs(game: Game): QuestGraphs {
  const files = new Map<string, GraphFile>();
  for (const { bundle, entry } of [...game.list(".w2quest"), ...game.list(".w2phase")]) {
    files.set(entry.path, { bundle, resource: parseResource(game.read(entry.path), entry.path) });
  }
  const blocks = new Map<string, GraphBlock>();
  const next = new Map<string, Array<GraphEdge>>();
  const previous = new Map<string, Array<GraphEdge>>();
  const playedBy = new Map<string, Array<string>>();
  const add = (edge: GraphEdge): void => {
    for (const [map, key] of [
      [next, edge.from],
      [previous, edge.to],
    ] as const) {
      const list = map.get(key);
      if (list === undefined) map.set(key, [edge]);
      else list.push(edge);
    }
  };
  const ends = (file: GraphFile, graph: number, className: string): ReadonlyArray<number> =>
    file.resource.chunks
      .filter((chunk) => chunk.className === className && graphOf(file.resource, chunk) === graph)
      .map((chunk) => chunk.index);
  for (const [path, file] of files) {
    for (const chunk of file.resource.chunks) {
      const connections = chunkFields(file.resource, chunk).records("cachedConnections");
      if (connections.length === 0 && chunk.className !== OUTPUT_BLOCK) continue;
      const key = blockKey(path, chunk.index);
      blocks.set(key, { key, file, chunk });
      for (const connection of connections) {
        for (const target of connection.records("blocks")) {
          const to = target.chunk("ock");
          const toChunk = to === undefined ? undefined : file.resource.chunks[to];
          if (toChunk === undefined) continue;
          const toKey = blockKey(path, toChunk.index);
          if (!blocks.has(toKey)) blocks.set(toKey, { key: toKey, file, chunk: toChunk });
          add({ from: key, to: toKey, socket: target.string("putName") ?? "" });
        }
      }
    }
  }
  for (const [path, file] of files) {
    for (const chunk of file.resource.chunks) {
      if (chunk.className !== PHASE_BLOCK) continue;
      const fields = chunkFields(file.resource, chunk);
      const embedded = fields.chunk("embeddedGraph");
      const imported = fields.importPath("phase");
      const played =
        embedded !== undefined
          ? { file, graph: embedded }
          : imported === undefined
            ? undefined
            : (() => {
                const target = files.get(imported);
                return target === undefined
                  ? undefined
                  : { file: target, graph: topGraph(target.resource) };
              })();
      if (played === undefined || played.graph === -1) continue;
      const key = blockKey(path, chunk.index);
      if (!blocks.has(key)) blocks.set(key, { key, file, chunk });
      const after = [...(next.get(key) ?? [])];
      if (embedded === undefined && imported !== undefined) {
        playedBy.set(imported, [...(playedBy.get(imported) ?? []), key]);
      }
      const playedPath = played.file.resource.file;
      for (const input of ends(played.file, played.graph, INPUT_BLOCK)) {
        add({ from: key, to: blockKey(playedPath, input), socket: "In" });
      }
      for (const output of ends(played.file, played.graph, OUTPUT_BLOCK)) {
        for (const edge of after) {
          add({ from: blockKey(playedPath, output), to: edge.to, socket: edge.socket });
        }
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
