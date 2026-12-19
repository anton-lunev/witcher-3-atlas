import { expect, test } from "vitest";
import { lastmods, pageText } from "../../tools/lastmod.ts";

test("a page keeps its date until its text changes", () => {
  const first = lastmods({}, "2026-12-18");
  expect(first.stamp("/", "home")).toBe("2026-12-18");
  expect(first.stamp("/items/a", "sword")).toBe("2026-12-18");
  expect(first.changed()).toEqual(["/", "/items/a"]);

  const second = lastmods(first.book(), "2026-12-20");
  expect(second.stamp("/", "home")).toBe("2026-12-18");
  expect(second.stamp("/items/a", "sword, now sharper")).toBe("2026-12-20");
  expect(second.stamp("/items/b", "axe")).toBe("2026-12-20");
  expect(second.changed()).toEqual(["/items/a", "/items/b"]);
  // A page the build no longer publishes leaves the book.
  expect(Object.keys(lastmods(second.book(), "2026-12-21").book())).toEqual([]);
});

test("markup and asset names do not count as a change", () => {
  expect(pageText('<p class="a">Winter <b>Blade</b></p><img src="/data/x.1.webp">')).toBe(
    pageText('<p class="b">Winter <strong>Blade</strong></p>\n<img src="/data/x.2.webp">'),
  );
});
