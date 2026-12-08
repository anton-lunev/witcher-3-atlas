import { Order } from "effect";

/**
 * JSON data, as a schema encodes it. A key whose value is `undefined` is
 * allowed, because an optional field may be written that way; anything else
 * JSON cannot hold (a `Map`, a `Date`, a typed array, a `bigint`, a function)
 * is a compile error.
 */
export type Json =
  | null
  | boolean
  | number
  | string
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json | undefined };

/** Entries by key, compared by code unit. */
export const byKey = Order.mapInput(Order.String, ([key]: readonly [string, unknown]) => key);

const utf8 = new TextEncoder();

/**
 * `value` as UTF-8 JSON that is the same bytes for the same data: the keys of
 * every object sorted by code unit, arrays in their given order, no whitespace
 * and no trailing newline. Strings and numbers are written by `JSON.stringify`,
 * so `-0` is `0` and a lone surrogate is a `\u` escape. An object key whose
 * value is `undefined` is left out.
 *
 * Throws a plain `Error` for a number that is not finite, which
 * `JSON.stringify` would write as `null`, and for what the type rules out but
 * can still arrive through `any`: a hole or `undefined` in an array, a
 * function, a symbol. A cycle overflows the stack.
 */
export function stableJson(value: Json): Uint8Array {
  return utf8.encode(write(value));
}

function write(value: Json): string {
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new Error(`stableJson: ${value} is not a finite number`);
  }
  if (value === null || typeof value !== "object") {
    const text: unknown = JSON.stringify(value);
    if (typeof text !== "string") {
      throw new Error(`stableJson: a ${typeof value} is not JSON data`);
    }
    return text;
  }
  if (Array.isArray(value)) {
    // `Array.from` visits holes, which `map` skips.
    const items = Array.from(value, (item: Json | undefined, index) => {
      if (item === undefined) {
        throw new Error(`stableJson: item ${index} of an array is undefined`);
      }
      return write(item);
    });
    return `[${items.join(",")}]`;
  }
  const members = Object.entries(value)
    .toSorted(byKey)
    .flatMap(([key, member]) =>
      member === undefined ? [] : [`${JSON.stringify(key)}:${write(member)}`],
    );
  return `{${members.join(",")}}`;
}
