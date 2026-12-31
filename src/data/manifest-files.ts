import { ItemCatalogFile, LootFile, MonstersFile, SearchFile } from "./schema.ts";

export const largeFiles = {
  ItemCatalogFile,
  LootFile,
  SearchFile,
  MonstersFile,
};
export interface Decode {
  readonly file: keyof typeof largeFiles;
  readonly text: string;
}
export type Decoded = { readonly json: string } | { readonly issue: string };
