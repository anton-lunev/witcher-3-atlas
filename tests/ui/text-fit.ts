// Text that does not fit its box: scrolled past a hiding edge, cut by an ellipsis that no tooltip
// completes, or drawn outside its control.
const CONTROL =
  "button, [role=tab], [role=option], [role=menuitemradio], [role=menuitem], a, label, h2, h3, h4";

const scrolls = (value: string): boolean => value === "auto" || value === "scroll";

const visible = (element: Element): boolean => {
  const box = element.getBoundingClientRect();
  if (box.width <= 1 || box.height <= 1) return false;
  if (box.right <= 0 || box.bottom <= 0 || box.left >= innerWidth || box.top >= innerHeight) {
    return false;
  }
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    // Visually hidden, as the skip link and the screen-reader headings are.
    if (style.clipPath !== "none" || at.classList.contains("sr-only")) return false;
    if (at !== element && (style.overflowX !== "visible" || style.overflowY !== "visible")) {
      const edge = at.getBoundingClientRect();
      const outside =
        box.bottom <= edge.top + 1 ||
        box.top >= edge.bottom - 1 ||
        box.right <= edge.left + 1 ||
        box.left >= edge.right - 1;
      if (outside) return false;
    }
  }
  return true;
};

const blockOf = (element: Element): Element => {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    if (getComputedStyle(at).display !== "inline") return at;
  }
  return element;
};

// An ellipsis is fine only where a tooltip holds the whole text.
const titled = (element: Element): boolean => {
  const text = element.textContent?.trim() ?? "";
  return text !== "" && element.closest("[title]")?.getAttribute("title")?.includes(text) === true;
};

const ownText = (element: Element): string =>
  [...element.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? "")
    .join("")
    .trim();

export function overflowingText(root: Element = document.body): Array<string> {
  const found = new Set<string>();
  for (const element of root.querySelectorAll("*")) {
    const text = ownText(element);
    if (text === "" || element.closest("svg, canvas") !== null || !visible(element)) continue;
    const name = `"${text.slice(0, 60)}"`;
    const block = blockOf(element);
    const style = getComputedStyle(block);
    if (!scrolls(style.overflowX) && block.scrollWidth > block.clientWidth + 1) {
      const cut = style.overflowX !== "visible";
      if (!(cut && style.textOverflow === "ellipsis" && titled(block))) {
        found.add(
          `${name}: ${cut ? "cut off" : "overflows"} (${block.scrollWidth} > ${block.clientWidth})`,
        );
      }
    }
    if (
      style.overflowY !== "visible" &&
      !scrolls(style.overflowY) &&
      // A descender below a one-line box is not a lost line.
      block.scrollHeight > block.clientHeight + 4 &&
      !titled(block)
    ) {
      found.add(`${name}: cut at the bottom (${block.scrollHeight} > ${block.clientHeight})`);
    }
    const control = element.closest(CONTROL);
    if (control === null || !visible(control)) continue;
    const edge = control.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    // A range runs on past a box that cuts it; only the part inside that box is drawn.
    const clip = style.overflowX === "visible" ? undefined : block.getBoundingClientRect();
    const outside = [...range.getClientRects()].some(
      (line) =>
        line.width > 0.5 &&
        (Math.max(line.left, clip?.left ?? -Infinity) < edge.left - 0.5 ||
          Math.min(line.right, clip?.right ?? Infinity) > edge.right + 0.5 ||
          // A box trimmed to its caps (`text-box`) is shorter than its line box by design.
          line.top < edge.top - line.height / 2 ||
          line.bottom > edge.bottom + line.height / 2),
    );
    if (outside) found.add(`${name}: leaves its ${control.tagName}`);
  }
  return [...found];
}
