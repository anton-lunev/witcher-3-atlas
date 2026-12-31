import { Option, Schema } from "effect";
import { PackError } from "./pack-error.ts";

export { PackError };

// The binary container of a 3D pack (docs/3d-integration.md, Container). Little-endian throughout.
export const MAGIC = 0x50443341;
export const ALIGNMENT = 8;

const ARRAYS = {
  u8: Uint8Array,
  i8: Int8Array,
  u16: Uint16Array,
  i16: Int16Array,
  u32: Uint32Array,
  i32: Int32Array,
  f32: Float32Array,
} as const;
export type SectionType = keyof typeof ARRAYS;
export type SectionArray<T extends SectionType> = InstanceType<(typeof ARRAYS)[T]>;

export const ContainerHeader = Schema.Struct({
  sections: Schema.Record(
    Schema.String,
    Schema.Struct({
      type: Schema.Literals(["u8", "i8", "u16", "i16", "u32", "i32", "f32"]),
      offset: Schema.Natural,
      length: Schema.Natural,
      gzip: Schema.Boolean,
    }),
  ),
});
const decodeHeader = Schema.decodeOption(Schema.fromJsonString(ContainerHeader));

export interface Pack {
  readonly has: (name: string) => boolean;
  readonly read: <T extends SectionType>(name: string, type: T) => SectionArray<T>;
}

const HEADER_BYTES = 8;
const decoder = new TextDecoder();

const inflate = (bytes: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> =>
  new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();

export async function openPack(buffer: ArrayBuffer): Promise<Pack> {
  const view = new DataView(buffer);
  if (buffer.byteLength < HEADER_BYTES || view.getUint32(0, true) !== MAGIC)
    throw new PackError("not a pack");
  const headerLength = view.getUint32(4, true);
  const start = HEADER_BYTES + headerLength;
  if (start > buffer.byteLength) throw new PackError("a cut header");
  const header = Option.getOrUndefined(
    decodeHeader(decoder.decode(new Uint8Array(buffer, HEADER_BYTES, headerLength))),
  );
  if (header === undefined) throw new PackError("a header the app cannot read");
  const sections = new Map(
    await Promise.all(
      Object.entries(header.sections).map(async ([name, { type, offset, length, gzip }]) => {
        const at = start + offset;
        if (at + length > buffer.byteLength) throw new PackError(`cut section ${name}`);
        const bytes = gzip
          ? await inflate(new Uint8Array(buffer, at, length))
          : buffer.slice(at, at + length);
        if (bytes.byteLength % ARRAYS[type].BYTES_PER_ELEMENT !== 0)
          throw new PackError(`cut element in ${name}`);
        return [name, { type, bytes }] as const;
      }),
    ),
  );
  return {
    has: (name) => sections.has(name),
    read: (name, type) => {
      const section = sections.get(name);
      if (section === undefined) throw new PackError(`no section ${name}`);
      if (section.type !== type) throw new PackError(`${name} holds ${section.type}, not ${type}`);
      return new ARRAYS[type](section.bytes) as SectionArray<typeof type>;
    },
  };
}
