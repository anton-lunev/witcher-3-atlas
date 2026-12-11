import { createContext } from "react";
import type { BestiaryId } from "../data/schema.ts";

export const OpenMonster = createContext<((entry: BestiaryId) => void) | undefined>(undefined);
