import {
  differs,
  pass,
  type CalibrationHistory,
  type OraclePropertyOptions,
} from "@tanstack/oracles";

export function compare<H>(
  checkpoint: string,
  model: (history: H) => unknown,
  read: (history: H) => unknown,
  wrong: unknown,
  history: CalibrationHistory = { enumerated: 0 },
): Pick<OraclePropertyOptions<H, unknown>, "model" | "driver" | "check" | "calibrations"> {
  return {
    model,
    driver(plan, observe) {
      try {
        observe(checkpoint, read(plan));
      } catch (error) {
        observe("threw", String(error));
      }
    },
    check: (_, trace, expected) =>
      differs(checkpoint, checkpoint, trace, [{ checkpoint, value: expected }]) ?? pass,
    calibrations: [
      {
        name: `reject wrong ${checkpoint}`,
        law: checkpoint,
        history,
        corrupt: () => [{ checkpoint, value: wrong }],
      },
    ],
  };
}

export function cases<H>(enumerated: ReadonlyArray<H>, state: (history: H) => string) {
  return {
    histories: { enumerated, states: [...new Set(enumerated.map(state))] },
    reached: (history: H) => [state(history)],
  };
}
