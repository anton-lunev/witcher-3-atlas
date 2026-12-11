// The item tooltips ship in shards so an opened tooltip loads one small file; the extractor and the
// atlas pick an item's shard with the same hash (docs/data-sources.md, Item tooltip).
export const ITEM_DETAIL_SHARDS = 64;

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export function itemShard(id: string, shards: number): number {
  let hash = FNV_OFFSET;
  for (let index = 0; index < id.length; index++) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash % shards;
}
