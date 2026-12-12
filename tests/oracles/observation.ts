import { differs, pass, type Observation } from "@tanstack/oracles";

// One complete value per history. Comparing the trace too catches an omitted or repeated result.
export function observation(law: string, witness: string, mistake: string, wrong: unknown) {
  return {
    timeout: 10_000,
    check: (
      _plan: NoInfer<unknown>,
      actual: ReadonlyArray<Observation>,
      expected: NoInfer<unknown>,
    ) => differs(law, law, actual, [{ checkpoint: law, value: expected }]) ?? pass,
    calibrations: [
      {
        name: mistake,
        law,
        history: { constructed: witness },
        corrupt: () => [{ checkpoint: law, value: wrong }],
      },
    ],
  };
}
export const campaign = { fixedSeeds: [5302], runs: 100 };
