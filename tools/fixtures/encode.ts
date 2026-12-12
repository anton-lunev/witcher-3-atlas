/** Appends `bytes` to `out` one by one, so a long input does not overflow the argument limit of `push`. */
export function append(out: Array<number>, bytes: Iterable<number>): void {
  for (const byte of bytes) {
    out.push(byte);
  }
}

/** The little-endian bytes that `write` stores in a view of `size` bytes. */
export function scalar(size: number, write: (view: DataView) => void): Array<number> {
  const view = new DataView(new ArrayBuffer(size));
  write(view);
  return [...new Uint8Array(view.buffer)];
}

export const u16 = (value: number): Array<number> =>
  scalar(2, (view) => view.setUint16(0, value, true));
export const u32 = (value: number): Array<number> =>
  scalar(4, (view) => view.setUint32(0, value, true));
export const f32 = (value: number): Array<number> =>
  scalar(4, (view) => view.setFloat32(0, value, true));

/**
 * The variable-length integer that `ByteReader.varInt` reads, with the first
 * byte's sign flag `0x80` set when `sign` is. A value that is not a natural
 * number is a fixture mistake.
 */
export function encodeVarInt(value: number, sign = false): Array<number> {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${value} is not a natural number`);
  }
  const bytes: Array<number> = [];
  let group = value % 0x40;
  let rest = Math.floor(value / 0x40);
  let signFlag = sign ? 0x80 : 0;
  let continuation = 0x40;
  while (rest > 0) {
    bytes.push(signFlag | continuation | group);
    group = rest % 0x80;
    rest = Math.floor(rest / 0x80);
    signFlag = 0;
    continuation = 0x80;
  }
  bytes.push(signFlag | group);
  return bytes;
}

// Game XML uses a UTF-8 BOM and CRLF, including after the last line.
export const xml = (lines: ReadonlyArray<string>): Uint8Array =>
  new TextEncoder().encode(`\uFEFF${lines.join("\r\n")}\r\n`);
