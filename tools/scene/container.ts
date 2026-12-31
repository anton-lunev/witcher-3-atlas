import { ALIGNMENT, MAGIC, type SectionType } from "../../src/scene/pack.ts";

export interface Section {
  readonly type: SectionType;
  readonly data: ArrayBufferView;
  /** False for bytes that are already compressed, such as WebP. */
  readonly gzip?: boolean;
}

/** The container `openPack` reads. `gzip` is passed in, so a browser test can write one too. */
export function writeContainer(
  sections: Readonly<Record<string, Section>>,
  gzip?: (bytes: Uint8Array) => Uint8Array,
): Uint8Array<ArrayBuffer> {
  let offset = 0;
  const parts = Object.entries(sections).map(([name, section]) => {
    const { buffer, byteOffset, byteLength } = section.data;
    const raw = new Uint8Array(buffer, byteOffset, byteLength);
    const packed = gzip !== undefined && section.gzip !== false ? gzip(raw) : undefined;
    const stored = packed !== undefined && packed.length < raw.length ? packed : raw;
    const at = offset;
    offset = Math.ceil((offset + stored.length) / ALIGNMENT) * ALIGNMENT;
    return { name, type: section.type, at, stored, gzip: stored === packed };
  });
  const header = new TextEncoder().encode(
    JSON.stringify({
      sections: Object.fromEntries(
        parts.map((part) => [
          part.name,
          { type: part.type, offset: part.at, length: part.stored.length, gzip: part.gzip },
        ]),
      ),
    }),
  );
  const file = new Uint8Array(8 + header.length + offset);
  const view = new DataView(file.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, header.length, true);
  file.set(header, 8);
  for (const { at, stored } of parts) file.set(stored, 8 + header.length + at);
  return file;
}
