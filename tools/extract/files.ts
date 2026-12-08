import { readSync } from "node:fs";
import { CorruptInput } from "./errors.ts";

/**
 * Reads exactly `length` bytes at `position` of the open file `fd` into a new
 * buffer, or throws `CorruptInput` for `file` where the file ends. Readers of
 * large files use it to fetch one part at a time instead of the whole file.
 */
export function readAt(fd: number, file: string, position: number, length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let filled = 0;
  while (filled < length) {
    const read = readSync(fd, bytes, filled, length - filled, position + filled);
    if (read === 0) {
      throw new CorruptInput({
        file,
        offset: position + filled,
        reason: `the file ends before ${length} bytes at ${position} were read`,
      });
    }
    filled += read;
  }
  return bytes;
}
