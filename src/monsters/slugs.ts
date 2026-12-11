import type { BestiaryFile, BestiaryId, StringsFile } from "../data/schema.ts";
import { entryName } from "./model.ts";

export function slugOf(name: string): string {
  return name
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036f]/gu, "")
    .toLowerCase()
    .replaceAll(/['’]/gu, "")
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-|-$/gu, "");
}

export function bestiaryEntities(file: BestiaryFile, english: StringsFile) {
  const byId = new Map<BestiaryId, string>();
  const byEntity = new Map<string, BestiaryId>();
  // Resolve duplicate English names in GUID order so sorting the journal never changes a URL.
  for (const entry of file.entries.toSorted((a, b) => a.id.localeCompare(b.id))) {
    const base = slugOf(entryName(entry, english)) || entry.id.toLowerCase();
    let entity = `bestiary/${base}`;
    while (byEntity.has(entity)) entity += `-${entry.id.toLowerCase()}`;
    byId.set(entry.id, entity);
    byEntity.set(entity, entry.id);
  }
  return { byId, byEntity };
}
