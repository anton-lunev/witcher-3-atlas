import { Predicate } from "effect";
import type { Cr2wChunk, Resource } from "./cr2w.ts";
import { CorruptInput } from "./errors.ts";

export interface Vector3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Typed access to the decoded properties of one struct or chunk. Each accessor
 * returns `undefined` for a field that is not stored, and throws `CorruptInput`
 * naming the record and the field for a field of another type. The accessors
 * are plain functions, so one can be passed on: `fields.required("name", fields.string)`.
 */
export interface StoredFields {
  readonly string: (field: string) => string | undefined;
  /** Any stored number, NaN and the infinities included. */
  readonly number: (field: string) => number | undefined;
  /** A stored number that is finite; NaN or an infinity is refused. */
  readonly finite: (field: string) => number | undefined;
  readonly strings: (field: string) => ReadonlyArray<string> | undefined;
  readonly boolean: (field: string) => boolean | undefined;
  /** The index of the chunk a handle points at; a null handle counts as not stored. */
  readonly chunk: (field: string) => number | undefined;
  /** The chunk indexes of an array of handles; one that is not stored is empty. */
  readonly chunks: (field: string) => ReadonlyArray<number>;
  /** A `Vector` whose components are finite. */
  readonly vector: (field: string) => Vector3 | undefined;
  /** Each `Vector` of an array, a component that is not stored as 0 and one that is not finite refused; an array that is not stored is empty. */
  readonly vectors: (field: string) => ReadonlyArray<Vector3>;
  readonly struct: (field: string) => StoredFields | undefined;
  /** The `{ variantType, value }` of a `CVariant`; an empty variant (`null`) counts as not stored. */
  readonly variant: (field: string) => StoredFields | undefined;
  /** The depot path of a `soft:` or handle reference to an import; a null reference counts as not stored. */
  readonly importPath: (field: string) => string | undefined;
  /** The depot path of a reference to an import; a reference that is null or names a chunk of the same file counts as not stored. */
  readonly importPathOrNone: (field: string) => string | undefined;
  /** An array of structs, each named "<where>, record <index> of <field>" in errors; one that is not stored is empty. */
  readonly records: (field: string) => ReadonlyArray<StoredFields>;
  /** What `read` returns for `field`, which must be stored. */
  readonly required: <T>(field: string, read: (field: string) => T | undefined) => T;
}

/**
 * True for a plain object, the form of a decoded struct or class value. A
 * `RawValue`, an array and a typed array are not.
 */
export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);

const isStrings = (value: unknown): value is ReadonlyArray<string> =>
  Array.isArray(value) && value.every(Predicate.isString);

/** The index a decoded handle `{ chunk }` points at; `undefined` for any other value. */
export const chunkOf = (value: unknown): number | undefined =>
  isRecord(value) && Predicate.isNumber(value["chunk"]) ? value["chunk"] : undefined;

/** A stored `Vector` in lower case, with a component that is not stored as 0. */
export function vectorOf(value: unknown): Vector3 | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const { X: x = 0, Y: y = 0, Z: z = 0 } = value;
  return typeof x === "number" && typeof y === "number" && typeof z === "number"
    ? { x, y, z }
    : undefined;
}

/**
 * The fields of `value`, a decoded struct. `where` names it in errors, such as
 * "record 3" or "chunk 0"; the values are already decoded, so the offset is 0.
 */
export function storedFields(file: string, where: string, value: unknown): StoredFields {
  const corrupt = (reason: string): CorruptInput => new CorruptInput({ file, offset: 0, reason });
  if (!isRecord(value)) {
    throw corrupt(`${where} is not a struct`);
  }
  const typed =
    <T>(is: (stored: unknown) => stored is T, what: string) =>
    (field: string): T | undefined => {
      const stored = value[field];
      if (stored !== undefined && !is(stored)) {
        throw corrupt(`${where}: ${field} is not ${what}`);
      }
      return stored;
    };
  // A handle to a chunk of the same file, `{ chunk }`, counts as not stored when `chunkIsNone`.
  const importPathOf = (field: string, chunkIsNone: boolean): string | undefined => {
    const stored = value[field];
    if (stored === undefined || stored === null) {
      return undefined;
    }
    if (isRecord(stored)) {
      const path = stored["import"];
      if (Predicate.isString(path)) {
        return path;
      }
      if (chunkIsNone && Predicate.isNumber(stored["chunk"])) {
        return undefined;
      }
    }
    throw corrupt(`${where}: ${field} is not a reference to an import`);
  };
  const fields: StoredFields = {
    string: typed(Predicate.isString, "a string"),
    number: typed(Predicate.isNumber, "a number"),
    finite: typed(isFiniteNumber, "a finite number"),
    strings: typed(isStrings, "a list of strings"),
    boolean: typed(Predicate.isBoolean, "a boolean"),
    chunk: (field) => {
      const stored = value[field];
      if (stored === undefined || stored === null) {
        return undefined;
      }
      const chunk = chunkOf(stored);
      if (chunk === undefined) {
        throw corrupt(`${where}: ${field} is not a reference to a chunk`);
      }
      return chunk;
    },
    chunks: (field) => {
      const stored = value[field];
      if (stored === undefined) {
        return [];
      }
      const chunks = Array.isArray(stored) ? stored.map(chunkOf) : [undefined];
      if (!chunks.every(Predicate.isNumber)) {
        throw corrupt(`${where}: ${field} is not a list of references to chunks`);
      }
      return chunks;
    },
    vector: (field) => {
      const stored = value[field];
      if (stored === undefined) {
        return undefined;
      }
      const vector = vectorOf(stored);
      if (vector === undefined || ![vector.x, vector.y, vector.z].every(isFiniteNumber)) {
        throw corrupt(`${where}: ${field} is not a vector of finite numbers`);
      }
      return vector;
    },
    vectors: (field) =>
      fields.records(field).map((point) => ({
        x: point.finite("X") ?? 0,
        y: point.finite("Y") ?? 0,
        z: point.finite("Z") ?? 0,
      })),
    struct: (field) => {
      const stored = value[field];
      return stored === undefined ? undefined : storedFields(file, `${where}, ${field}`, stored);
    },
    variant: (field) => {
      const stored = value[field];
      return stored === undefined || stored === null
        ? undefined
        : storedFields(file, `${where}, ${field}`, stored);
    },
    importPath: (field) => importPathOf(field, false),
    importPathOrNone: (field) => importPathOf(field, true),
    records: (field) => {
      const stored = value[field];
      if (stored === undefined) {
        return [];
      }
      if (!Array.isArray(stored)) {
        throw corrupt(`${where}: ${field} is not an array`);
      }
      return stored.map((record: unknown, index) =>
        storedFields(file, `${where}, record ${index} of ${field}`, record),
      );
    },
    required: (field, read) => {
      const stored = read(field);
      if (stored === undefined) {
        throw corrupt(`${where}: ${field} is missing`);
      }
      return stored;
    },
  };
  return fields;
}

/** The fields of `chunk`, a chunk of `resource`, named in errors as "chunk <index>". */
export function chunkFields(resource: Pick<Resource, "file">, chunk: Cr2wChunk): StoredFields {
  return storedFields(resource.file, `chunk ${chunk.index}`, chunk.properties);
}

/** The fields of chunk 0 of `resource` when its class is `className`; otherwise corrupt input naming the class found. */
export function rootFields(resource: Resource, className: string): StoredFields {
  const root = resource.chunks[0];
  if (root?.className !== className) {
    throw new CorruptInput({
      file: resource.file,
      offset: 0,
      reason: `${root === undefined ? "there is no chunk 0" : `chunk 0 is a ${root.className}`}, where a ${className} belongs`,
    });
  }
  return chunkFields(resource, root);
}
