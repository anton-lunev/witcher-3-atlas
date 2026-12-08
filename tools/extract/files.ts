import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { CorruptInput, MissingResource } from "./errors.ts";

/** A file kept open and read by offset: readers of large files fetch one part at a time. */
export interface OpenFile {
  readonly file: string;
  readonly size: number;
  /** Exactly `length` bytes at `position` in a new buffer, or `CorruptInput` where the file ends. */
  readonly read: (position: number, length: number) => Uint8Array;
  /** A second call does nothing. */
  readonly close: () => void;
}

/**
 * Opens `file` for reading. A file that does not exist is `MissingResource`;
 * any other failure of the operating system is rethrown as it is, because it
 * says nothing about the bytes.
 */
export function openFile(file: string): OpenFile {
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
  } catch (error) {
    // Asks the file system again, as `openGame` does, instead of reading the error's code.
    let missing = false;
    try {
      missing = statSync(file, { throwIfNoEntry: false }) === undefined;
    } catch {
      // The open error is the one to report; the failure of this second question adds nothing.
    }
    if (missing) {
      throw new MissingResource({ depotPath: file });
    }
    throw error;
  }
  let size: number;
  try {
    size = fstatSync(fd).size;
  } catch (error) {
    closeSync(fd);
    throw error;
  }
  return {
    file,
    size,
    read: (position, length) => {
      if (fd === undefined) {
        // A caller's mistake, not damaged input; the descriptor number may already belong to another file.
        throw new Error(`${file}: read after close`);
      }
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
    },
    close: () => {
      if (fd !== undefined) {
        closeSync(fd);
        fd = undefined;
      }
    },
  };
}
