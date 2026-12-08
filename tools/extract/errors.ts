import { Schema } from "effect";

/** The file is from a game build whose layout the reader does not know. */
export class UnsupportedVersion extends Schema.TaggedError<
  UnsupportedVersion,
  { readonly brand: unique symbol }
>()("UnsupportedVersion", {
  file: Schema.String,
  found: Schema.String,
  supported: Schema.String,
}) {}

/** The file is truncated or damaged at `offset`. */
export class CorruptInput extends Schema.TaggedError<
  CorruptInput,
  { readonly brand: unique symbol }
>()("CorruptInput", {
  file: Schema.String,
  offset: Schema.Finite,
  reason: Schema.String,
}) {}

/** A resource that the game data refers to is not in any bundle. */
export class MissingResource extends Schema.TaggedError<
  MissingResource,
  { readonly brand: unique symbol }
>()("MissingResource", {
  depotPath: Schema.String,
}) {}
