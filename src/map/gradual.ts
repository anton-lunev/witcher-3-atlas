// Work that idle time runs in slices yields every so many items; run inline, it is drained at once.
export const SLICE_ITEMS = 512;

export type Gradual<T> = Generator<void, T, void>;

export function drain<T>(job: Gradual<T>): T {
  for (;;) {
    const step = job.next();
    if (step.done === true) return step.value;
  }
}
