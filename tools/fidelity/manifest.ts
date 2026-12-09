// The form of the reference folder: `manifest.json` and the reference PNGs it names. The folder is
// made outside the repository from the game (docs/ui.md section 11); nothing in it is committed.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect, Schema } from "effect";

export const FidelityRatio = Schema.Literals([1, 2, 3]);
export type FidelityRatio = typeof FidelityRatio.Type;

const BoxSchema = Schema.Struct({
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
});

export const FidelityTarget = Schema.TaggedUnion({
  /** A `data-fidelity` name on `/design`. */
  Box: { name: Schema.String },
  /** A region of an app page at 1920 × 1080, CSS px. */
  Screen: { path: Schema.String, crop: BoxSchema },
});
export type FidelityTarget = typeof FidelityTarget.Type;

/** One 8-bit colour channel. */
const Channel = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 255 }));

const Calibration = Schema.Struct({ share: Schema.Finite, ssim: Schema.Finite });

export const FidelityJudgement = Schema.TaggedUnion({
  Fixed: { pixel: Schema.Int, share: Schema.Finite, ssim: Schema.Finite },
  // Each key is optional: a record with literal keys would otherwise require all three, and an
  // entry carries the numbers of its own ratios only (`loadManifest` checks that they are there).
  Calibrated: {
    pixel: Schema.Int,
    calibration: Schema.Record(Schema.Literals(["1", "2", "3"]), Schema.optionalKey(Calibration)),
  },
});
export type FidelityJudgement = typeof FidelityJudgement.Type;

export const FidelityEntry = Schema.Struct({
  id: Schema.String,
  group: Schema.String,
  /** A PNG in the folder; `{ratio}` is replaced by 1, 2 or 3. */
  reference: Schema.String,
  ratios: Schema.NonEmptyArray(FidelityRatio),
  target: FidelityTarget,
  align: Schema.Literals(["anchor", "search"]),
  radius: Schema.Int,
  judgement: FidelityJudgement,
  /**
   * Rectangles made transparent before comparing, in CSS px of the compared images (the reference
   * and the app's capture after `targetCrop`), scaled by the ratio: text and run-time content,
   * whose glyph differences section 11 does not count. Blanked in both images, or only in the
   * app's against an opaque reference.
   */
  exclude: Schema.optionalKey(Schema.Array(BoxSchema)),
  /** The colour put behind both images, instead of the map's base colour or a screenshot's border. */
  background: Schema.optionalKey(Schema.Tuple([Channel, Channel, Channel])),
  /** The part of the app's capture that is compared, in CSS px, scaled by the ratio. */
  targetCrop: Schema.optionalKey(BoxSchema),
  /** A known open item: its numbers are reported under "open" with this text, never as within. */
  open: Schema.optionalKey(Schema.String),
});
export type FidelityEntry = typeof FidelityEntry.Type;

/**
 * A box on `/design` that is not compared: it has no game original (the atlas's own elements,
 * `docs/ui.md` section 12), or `docs/ui.md` compares it otherwise (text, section 11.4).
 */
export const FidelityExemption = Schema.Struct({
  /** The box's `data-fidelity` name. */
  box: Schema.String,
  /** The section of `docs/ui.md` that says why the box is not compared, such as `12`. */
  section: Schema.String.check(Schema.isPattern(/^[0-9]+(\.[0-9]+)*$/)),
  reason: Schema.String,
});
export type FidelityExemption = typeof FidelityExemption.Type;

export const FidelityManifest = Schema.Struct({
  version: Schema.Literal(1),
  entries: Schema.Array(FidelityEntry),
  /** Boxes the coverage rule counts as covered without an entry; each is listed in the results. */
  exemptions: Schema.optionalKey(Schema.Array(FidelityExemption)),
});
export type FidelityManifest = typeof FidelityManifest.Type;

/** The reference folder's manifest is unreadable, or does not fit the files beside it. */
export class FidelityManifestError extends Schema.TaggedError<
  FidelityManifestError,
  { readonly brand: unique symbol }
>()("FidelityManifestError", {
  folder: Schema.String,
  message: Schema.String,
}) {}

/** The path, relative to the folder, of an entry's reference at one ratio. */
export const referenceFile = (entry: FidelityEntry, ratio: FidelityRatio): string =>
  entry.reference.replaceAll("{ratio}", String(ratio));

/** What is wrong with the entries and exemptions, each line starting with the entry's ID or box. */
function problemsOf(folder: string, manifest: FidelityManifest): ReadonlyArray<string> {
  const problems: Array<string> = [];
  const seen = new Set<string>();
  const compared = new Set<string>();
  for (const entry of manifest.entries) {
    if (seen.has(entry.id)) problems.push(`${entry.id}: a second entry has this ID`);
    seen.add(entry.id);
    if (entry.target._tag === "Box") compared.add(entry.target.name);
    if (new Set(entry.ratios).size !== entry.ratios.length) {
      problems.push(`${entry.id}: a ratio is listed twice in ${entry.ratios.join(", ")}`);
    }
    for (const ratio of entry.ratios) {
      const { judgement } = entry;
      if (judgement._tag === "Calibrated" && judgement.calibration[`${ratio}`] === undefined) {
        problems.push(`${entry.id}: no calibration numbers for ratio ${ratio}`);
      }
      const file = referenceFile(entry, ratio);
      if (!existsSync(join(folder, file))) {
        problems.push(`${entry.id}: the reference ${file} does not exist`);
      }
    }
  }
  const exempt = new Set<string>();
  for (const { box } of manifest.exemptions ?? []) {
    if (exempt.has(box)) problems.push(`${box}: a second exemption names this box`);
    if (compared.has(box)) problems.push(`${box}: exempt, but an entry compares it`);
    exempt.add(box);
  }
  return problems;
}

const load = Effect.fnUntraced(function* (
  folder: string,
): Effect.fn.Return<FidelityManifest, FidelityManifestError> {
  const file = join(folder, "manifest.json");
  const text = yield* Effect.tryPromise({
    try: () => readFile(file, "utf8"),
    catch: (cause) => new FidelityManifestError({ folder, message: `${file}: ${String(cause)}` }),
  });
  const manifest = yield* Schema.decodeEffect(Schema.fromJsonString(FidelityManifest))(text).pipe(
    Effect.mapError(
      (issue) => new FidelityManifestError({ folder, message: `${file}: ${String(issue)}` }),
    ),
  );
  const problems = problemsOf(folder, manifest);
  if (problems.length > 0) {
    return yield* new FidelityManifestError({ folder, message: problems.join("\n") });
  }
  return manifest;
});

/**
 * Reads `<folder>/manifest.json`. Rejects with a `FidelityManifestError` when the file does not
 * decode, when two entries have one ID, when an entry lists a ratio twice, when a `Calibrated`
 * entry lacks the numbers of one of its ratios, when a reference file is missing for one of its
 * ratios, or when a box is exempted twice or both exempted and compared; each problem names the
 * entry or the box.
 */
export const loadManifest = (folder: string): Promise<FidelityManifest> =>
  Effect.runPromise(load(folder));
