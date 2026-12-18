import { createContext } from "react";

export type ImportState =
  | { readonly kind: "idle" | "importing" | "imported" | "corrupt" | "notSave" }
  | { readonly kind: "unsupported"; readonly version: number }
  | { readonly kind: "newerGame" }
  | { readonly kind: "tooLarge" };

export interface SaveImportState {
  readonly state: ImportState;
  readonly pending: boolean;
}

export const SaveImportContext = createContext<SaveImportState>({
  state: { kind: "idle" },
  pending: false,
});
