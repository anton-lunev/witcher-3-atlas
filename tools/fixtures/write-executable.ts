import { fileVersionKey } from "../extract/game.ts";

/**
 * An executable that holds only its `FileVersion` text: 2 zero bytes, the key,
 * 2 zero bytes, `fileVersion` in UTF-16LE with its NUL, and 8 zero bytes. The
 * key ends at 26, so the value starts at 28, the next multiple of 4, where
 * `readGameBuild` looks for it.
 */
export function writeExecutable(fileVersion: string): Uint8Array {
  return Buffer.concat([
    Buffer.alloc(2),
    fileVersionKey(),
    Buffer.alloc(2),
    Buffer.from(`${fileVersion}\0`, "utf16le"),
    Buffer.alloc(8),
  ]);
}
