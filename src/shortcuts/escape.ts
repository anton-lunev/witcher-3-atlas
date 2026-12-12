// Safari can report the last IME keystroke after compositionend with keyCode 229.
export function isDismissKey(event: KeyboardEvent): boolean {
  return event.key === "Escape" && !event.isComposing && event.keyCode !== 229 && !event.repeat;
}
