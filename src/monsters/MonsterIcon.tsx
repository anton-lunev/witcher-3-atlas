import type { ReactNode } from "react";
import type { BestiaryArtFile } from "../data/schema.ts";

export function MonsterIcon(props: { readonly file: BestiaryArtFile | undefined }): ReactNode {
  const slot = "size-10 shrink-0 rounded-full border border-w3-frame";
  return props.file === undefined ? (
    <span aria-hidden="true" className={slot} />
  ) : (
    <img
      src={`${import.meta.env.BASE_URL}${props.file}`}
      alt=""
      width={64}
      height={64}
      decoding="async"
      loading="lazy"
      className={slot}
    />
  );
}
