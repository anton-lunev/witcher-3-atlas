// TextDecoder("latin1") substitutes Windows-1252 characters. Keep one code point per byte and
// bound the argument list for large resource tables.
export function singleByteText(bytes: Uint8Array): string {
  let text = "";
  const chunk = 8192;
  for (let at = 0; at < bytes.length; at += chunk) {
    text += String.fromCharCode(...bytes.subarray(at, at + chunk));
  }
  return text;
}
