import {
  ContainersFile,
  FeaturesFile,
  ItemCatalogFile,
  LootFile,
  SearchFile,
  QuestIndex,
  MonstersFile,
} from "./schema.ts";

export const largeFiles = {
  ContainersFile,
  FeaturesFile,
  ItemCatalogFile,
  LootFile,
  SearchFile,
  QuestIndex,
  MonstersFile,
};
export interface Decode {
  readonly file: keyof typeof largeFiles;
  readonly text: string;
}
export type Decoded = { readonly json: string } | { readonly issue: string };
