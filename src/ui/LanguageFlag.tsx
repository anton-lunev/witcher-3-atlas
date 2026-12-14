import { type ReactNode, useId } from "react";
import type { Locale } from "../i18n/locales.ts";

// Drawn here because Windows has no flag emoji; every flag shares one 3 : 2 box (docs/ui.md
// section 6.3, Language switch).
const FLAG = "h-4 w-6 shrink-0 rounded-xs outline outline-black/40";

function UnitedKingdom(): ReactNode {
  // A second flag on the page would otherwise reuse the first one's clip paths.
  const id = useId();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 60 30"
      preserveAspectRatio="xMidYMid slice"
      className={FLAG}
    >
      <clipPath id={`${id}-field`}>
        <path d="M0 0v30h60V0z" />
      </clipPath>
      <clipPath id={`${id}-saltire`}>
        <path d="M30 15h30v15zv15H0zH0V0zV0h30z" />
      </clipPath>
      <g clipPath={`url(#${id}-field)`}>
        <path d="M0 0v30h60V0z" fill="#012169" />
        <path d="M0 0l60 30m0-30L0 30" stroke="#fff" strokeWidth="6" />
        <path
          d="M0 0l60 30m0-30L0 30"
          clipPath={`url(#${id}-saltire)`}
          stroke="#c8102e"
          strokeWidth="4"
        />
        <path d="M30 0v30M0 15h60" stroke="#fff" strokeWidth="10" />
        <path d="M30 0v30M0 15h60" stroke="#c8102e" strokeWidth="6" />
      </g>
    </svg>
  );
}

function Russia(): ReactNode {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 9 6"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className={FLAG}
    >
      <path d="M0 0h9v2H0z" fill="#fff" />
      <path d="M0 2h9v2H0z" fill="#0039a6" />
      <path d="M0 4h9v2H0z" fill="#d52b1e" />
    </svg>
  );
}

const FLAGS: Readonly<Record<Locale, () => ReactNode>> = { en: UnitedKingdom, ru: Russia };

export function LanguageFlag(props: { readonly locale: Locale }): ReactNode {
  const Flag = FLAGS[props.locale];
  return <Flag />;
}
