import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import * as Transferable from "effect/workers/Transferable";
import {
  CorruptSave,
  SaveFromNewerGame,
  SaveSnapshot,
  UnsupportedSaveVersion,
} from "../data/schema.ts";

export class SaveRpcs extends RpcGroup.make(
  Rpc.make("DecodeSave", {
    // The file's ArrayBuffer is transferred to the worker, not copied.
    payload: { bytes: Transferable.Uint8Array },
    success: SaveSnapshot,
    error: Schema.Union([UnsupportedSaveVersion, SaveFromNewerGame, CorruptSave]),
  }),
) {}
