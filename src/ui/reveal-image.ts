// Calling decode before load would make a lazy image start fetching off screen.
export function revealImage(image: HTMLImageElement | null) {
  if (image === null) return;
  let active = true;
  const reveal = () => {
    if (active && image.naturalWidth > 0) image.removeAttribute("data-decoding");
  };
  const loaded = () => {
    if (typeof image.decode !== "function") reveal();
    else void image.decode().then(reveal, reveal);
  };
  image.setAttribute("data-decoding", "");
  if (image.complete) loaded();
  else image.addEventListener("load", loaded, { once: true });
  return () => {
    active = false;
    image.removeEventListener("load", loaded);
  };
}
