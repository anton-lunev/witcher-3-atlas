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
