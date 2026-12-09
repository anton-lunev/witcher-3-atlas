import { Schema } from "effect";
import { CorruptInput } from "./errors.ts";
import { type Vector3, isRecord } from "./stored-fields.ts";

export type Vec3 = Vector3;

/** Where an entity or a component is placed, with the parts a file does not store filled in. */
export interface Transform {
  readonly position: Vec3;
  /** Degrees; 0 when not stored. */
  readonly rotation: { readonly roll: number; readonly pitch: number; readonly yaw: number };
  /** 1 when not stored. */
  readonly scale: Vec3;
}

/** Rows of a 3 × 3 matrix that multiplies a column vector. */
export type Matrix3 = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

const Xyz = Schema.Struct({ x: Schema.Finite, y: Schema.Finite, z: Schema.Finite });

/** A decoded `EngineTransform`: the parts its flags name, the rotation in degrees, every component finite. */
const StoredTransform = Schema.Struct({
  position: Schema.optionalKey(Xyz),
  rotation: Schema.optionalKey(
    Schema.Struct({ roll: Schema.Finite, pitch: Schema.Finite, yaw: Schema.Finite }),
  ),
  scale: Schema.optionalKey(Xyz),
});
const isStoredTransform = Schema.is(StoredTransform);

/**
 * A decoded `EngineTransform` with the parts a file does not store filled in:
 * position 0, rotation 0 and scale 1. `undefined`, a transform that is not
 * stored at all, is the identity. Anything but a plain record of those parts,
 * such as the `RawValue` of a transform that did not decode, is corrupt input.
 */
export function transformOf(
  value: unknown,
  file: string,
): Transform & { readonly positionStored: boolean } {
  const stored = value === undefined ? {} : value;
  if (!isRecord(stored) || !isStoredTransform(stored)) {
    throw new CorruptInput({ file, offset: 0, reason: "not an EngineTransform" });
  }
  return {
    position: stored.position ?? { x: 0, y: 0, z: 0 },
    positionStored: stored.position !== undefined,
    rotation: stored.rotation ?? { roll: 0, pitch: 0, yaw: 0 },
    scale: stored.scale ?? { x: 1, y: 1, z: 1 },
  };
}

const RADIANS_PER_DEGREE = Math.PI / 180;

/**
 * `Rz(yaw) · Rx(pitch) · Ry(roll)` for column vectors, each a right-handed
 * rotation about its axis: the order of `docs/data-sources.md`, section
 * Interiors, part The join (b).
 */
export function rotationMatrix({ roll, pitch, yaw }: Transform["rotation"]): Matrix3 {
  const [sr, cr] = sinCos(roll);
  const [sp, cp] = sinCos(pitch);
  const [sy, cy] = sinCos(yaw);
  const z: Matrix3 = [
    [cy, -sy, 0],
    [sy, cy, 0],
    [0, 0, 1],
  ];
  const x: Matrix3 = [
    [1, 0, 0],
    [0, cp, -sp],
    [0, sp, cp],
  ];
  const y: Matrix3 = [
    [cr, 0, sr],
    [0, 1, 0],
    [-sr, 0, cr],
  ];
  return multiply(multiply(z, x), y);
}

const sinCos = (degrees: number): readonly [number, number] => {
  const radians = degrees * RADIANS_PER_DEGREE;
  return [Math.sin(radians), Math.cos(radians)];
};

/** The product `a · b`: `b` applies first to a column vector. */
export function multiply(a: Matrix3, b: Matrix3): Matrix3 {
  const row = ([a0, a1, a2]: Matrix3[number]): Matrix3[number] => [
    a0 * b[0][0] + a1 * b[1][0] + a2 * b[2][0],
    a0 * b[0][1] + a1 * b[1][1] + a2 * b[2][1],
    a0 * b[0][2] + a1 * b[1][2] + a2 * b[2][2],
  ];
  return [row(a[0]), row(a[1]), row(a[2])];
}

/** `position + R · (scale × point)`, the scale applied per component. */
export function applyTransform({ position, rotation, scale }: Transform, point: Vec3): Vec3 {
  const [r0, r1, r2] = rotationMatrix(rotation);
  const x = scale.x * point.x;
  const y = scale.y * point.y;
  const z = scale.z * point.z;
  return {
    x: position.x + r0[0] * x + r0[1] * y + r0[2] * z,
    y: position.y + r1[0] * x + r1[1] * y + r1[2] * z,
    z: position.z + r2[0] * x + r2[1] * y + r2[2] * z,
  };
}

/** The direction of the rotated local +X axis seen from above, in degrees from 0 up to but not including 360. */
export function headingOf(matrix: Matrix3): number {
  const degrees = Math.atan2(matrix[1][0], matrix[0][0]) / RADIANS_PER_DEGREE;
  // Adding 360 also turns -0 into 0.
  return ((degrees % 360) + 360) % 360;
}
