import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** What `run` throws, or `undefined` when it returns. */
export const caught = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
};

/** The UTF-8 bytes of `value`. */
export const text = (value: string): Uint8Array => new TextEncoder().encode(value);

/** Writes `bytes` to a file in a new temporary folder and returns its path. */
export const save = (bytes: Uint8Array): string => {
  const file = join(mkdtempSync(join(tmpdir(), "atlas-")), "game.file");
  writeFileSync(file, bytes);
  return file;
};
