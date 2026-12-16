const CAP_HEIGHT = 0.707;
const box = (element: Element) => element.getBoundingClientRect();

// How far a label's caps sit from its control's middle; a zero-size inline block marks the
// baseline, and the wrapper keeps it in the text's line box when the control is a flex container.
export const capsOffset = (control: Element, label: Element = control): number | undefined => {
  const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      (node.textContent ?? "").trim() === "" ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT,
  });
  const text = walker.nextNode();
  const parent = text?.parentElement;
  if (text === null || parent === null || parent === undefined) return undefined;
  const wrapper = document.createElement("span");
  const probe = document.createElement("span");
  probe.style.cssText = "display:inline-block;width:0;height:0";
  parent.insertBefore(wrapper, text);
  wrapper.append(probe, text);
  const baseline = box(probe).bottom;
  parent.insertBefore(text, wrapper);
  wrapper.remove();
  const size = Number.parseFloat(getComputedStyle(parent).fontSize);
  const bounds = box(control);
  return baseline - (CAP_HEIGHT * size) / 2 - (bounds.top + bounds.height / 2);
};

/** Where an element's last line has its baseline: an empty inline block sits on it. */
export function baseline(element: Element): number {
  const mark = document.createElement("span");
  mark.style.display = "inline-block";
  element.append(mark);
  const top = mark.getBoundingClientRect().top;
  mark.remove();
  return top;
}
