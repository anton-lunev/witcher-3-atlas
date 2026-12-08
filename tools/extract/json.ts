import { Order, Predicate } from "effect";

const utf8 = new TextEncoder();

/**
 * `value` as UTF-8 JSON that is the same bytes for the same data: the keys of
 * every object sorted by code unit, arrays in their given order, no whitespace
 * and no trailing newline. Strings and numbers are written by `JSON.stringify`,
 * so `-0` is `0` and a lone surrogate is a `\u` escape.
 *
 * An object key whose value is `undefined` is left out. Everything else that is
 * not JSON data throws a plain `Error` naming its path, where `JSON.stringify`
 * would write `null`, leave it out, throw or call `toJSON`: a number that is not
 * finite, `undefined` anywhere but as a key's value, a `bigint`, a symbol, a
 * function, an object with a symbol key, and any object other than an array or
 * a plain object (one whose prototype is `Object.prototype` or `null`), such as
 * a `Map`, a `Set`, a `Date` or a typed array. A cycle overflows the stack.
 */
export function stableJson(value: unknown): Uint8Array {
  return utf8.encode(write(value, "$"));
}

const byKey = Order.mapInput(Order.String, ([key]: readonly [string, unknown]) => key);

function write(value: unknown, path: string): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`stableJson: ${value} at ${path} is not a finite number`);
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item: unknown, index) => write(item, `${path}[${index}]`)).join(",")}]`;
  }
  if (Predicate.isObject(value)) {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error(
        `stableJson: ${Object.prototype.toString.call(value)} at ${path} is not a plain object`,
      );
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new Error(`stableJson: the object at ${path} has a symbol key`);
    }
    const members = Object.entries(value)
      .filter(([, member]) => member !== undefined)
      .toSorted(byKey)
      .map(([key, member]) => `${JSON.stringify(key)}:${write(member, `${path}.${key}`)}`);
    return `{${members.join(",")}}`;
  }
  throw new Error(`stableJson: a ${typeof value} at ${path} is not JSON data`);
}
