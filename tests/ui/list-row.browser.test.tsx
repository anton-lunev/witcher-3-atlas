/// <reference types="@vitest/browser-playwright" />
import { afterEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import "../../src/index.css";
import { ListAction, type ListRowKind, listLine, listRow } from "../../src/ui/ListRow.tsx";

afterEach(async () => {
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false, maxTouchPoints: 1 });
});

const near = (actual: number, expected: number, label: string) =>
  expect(
    Math.abs(actual - expected),
    `${label}: ${actual} px, not ${expected} px`,
  ).toBeLessThanOrEqual(0.5);

const KINDS = ["browse", "action", "item", "disclosure", "cluster", "result"] as const;

const ICON = <span className="size-8 shrink-0" />;

// A browse row skips rendering until it is near the viewport, and until then has its placeholder
// size: two frames let the browser lay it out.
const frames = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

const renderKinds = async () => {
  await render(
    <ul className="grid w-80">
      {KINDS.map((kind) => (
        <li key={kind} className="flex">
          <button type="button" className={listRow({ kind })}>
            {kind === "cluster" || kind === "result" ? null : ICON}
            {kind}
          </button>
        </li>
      ))}
    </ul>,
  );
  await frames();
};

const row = (name: string) => page.getByRole("button", { name, exact: true }).element();

test("each kind keeps its height, insets and gap", async () => {
  await renderKinds();
  const expected: Record<
    ListRowKind,
    { height: number; start: number; end: number; top: number; gap: number }
  > = {
    browse: { height: 44, start: 8, end: 8, top: 2, gap: 8 },
    action: { height: 40, start: 8, end: 8, top: 4, gap: 8 },
    item: { height: 40, start: 8, end: 8, top: 4, gap: 8 },
    disclosure: { height: 40, start: 0, end: 4, top: 2, gap: 8 },
    cluster: { height: 35, start: 40, end: 10, top: 0, gap: 0 },
    result: { height: 35, start: 10, end: 10, top: 4, gap: 0 },
  };
  for (const kind of KINDS) {
    const element = row(kind);
    const style = getComputedStyle(element);
    near(element.getBoundingClientRect().height, expected[kind].height, `${kind} height`);
    near(parseFloat(style.paddingInlineStart), expected[kind].start, `${kind} start`);
    near(parseFloat(style.paddingInlineEnd), expected[kind].end, `${kind} end`);
    near(parseFloat(style.paddingBlockStart), expected[kind].top, `${kind} top`);
    near(parseFloat(style.columnGap) || 0, expected[kind].gap, `${kind} gap`);
    expect(style.cursor, kind).toBe("pointer");
  }
});

test("every kind but the cluster card's eases its hover colours", async () => {
  await renderKinds();
  for (const kind of KINDS) {
    const style = getComputedStyle(row(kind));
    if (kind === "cluster") {
      expect(style.transitionDuration, kind).toBe("0s");
    } else {
      expect(style.transitionProperty, kind).toContain("background-color");
      expect(parseFloat(style.transitionDuration), kind).toBeGreaterThan(0);
      expect(style.transitionTimingFunction, kind).toBe("cubic-bezier(0, 0, 0.2, 1)");
    }
  }
});

test("on a touch screen the rows grow to 44 px", async () => {
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await renderKinds();
  for (const kind of KINDS)
    near(row(kind).getBoundingClientRect().height, 44, `${kind} touch height`);
});

test("browse and item buttons keep the full outline inside the scroller", async () => {
  await render(
    <div className="w3-scroll h-11 overflow-auto">
      <button type="button" className={listRow({ kind: "browse" })}>
        browse
      </button>
      <button type="button" className={listRow({ kind: "item" })}>
        {ICON}item
      </button>
    </div>,
  );
  for (const kind of ["browse", "item"]) {
    await userEvent.tab();
    const button = row(kind);
    expect(button).toHaveFocus();
    const style = getComputedStyle(button);
    expect([style.outlineWidth, style.outlineOffset]).toEqual(["2px", "-4px"]);
  }
});

test("browse rows band odd siblings unless the surrounding row owns the band", async () => {
  await render(
    <div inert>
      <button type="button" className={listRow({ kind: "browse" })}>
        banded
      </button>
      <button type="button" className={listRow({ kind: "browse" })}>
        even
      </button>
      <button type="button" className={listRow({ kind: "browse", band: "none" })}>
        clear
      </button>
      <button type="button" className={listRow({ kind: "browse" })} aria-current="true">
        current
      </button>
    </div>,
  );
  await frames();
  expect(getComputedStyle(row("banded")).backgroundColor).toBe("rgba(0, 0, 0, 0.45)");
  expect(getComputedStyle(row("even")).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(row("clear")).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(getComputedStyle(row("current")).backgroundColor).toBe("rgb(33, 31, 29)");
});

test("a static line has the row's box without its pointer or hover", async () => {
  await render(
    <ul className="w-80">
      <li>
        <span data-testid="line" className={listLine({ kind: "action" })}>
          {ICON}
          line
        </span>
      </li>
    </ul>,
  );
  const line = page.getByTestId("line").element();
  const style = getComputedStyle(line);
  near(line.getBoundingClientRect().height, 40, "line height");
  near(parseFloat(style.paddingInlineStart), 8, "line start");
  expect(style.cursor).toBe("auto");
  expect(style.transitionDuration).toBe("0s");
  await userEvent.hover(page.getByTestId("line"));
  expect(getComputedStyle(line).backgroundColor).toBe("rgba(0, 0, 0, 0)");
});

test("a stacked action puts its two lines at the start, 8 px apart; a line action centres its icon", async () => {
  await render(
    <ul className="w-80">
      <li>
        <ListAction layout="stacked" aria-label="stacked">
          <span>Velen</span>
          <span>3 places</span>
        </ListAction>
      </li>
      <li>
        <ListAction aria-label="line">
          {ICON}
          <span>Velen</span>
        </ListAction>
      </li>
    </ul>,
  );
  const stacked = row("stacked");
  const style = getComputedStyle(stacked);
  expect(style.flexDirection).toBe("column");
  const [name, summary] = [...stacked.children].map((child) => child.getBoundingClientRect());
  near(name!.left - stacked.getBoundingClientRect().left, 8, "stacked name start");
  near(summary!.top - name!.bottom, 8, "stacked line gap");
  const line = row("line");
  expect(getComputedStyle(line).alignItems).toBe("center");
  near(line.getBoundingClientRect().height, 40, "line action height");
});
