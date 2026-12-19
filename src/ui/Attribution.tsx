import { Link, useRouterState } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import type { ComponentProps, ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import { cn } from "../lib/utils.ts";
import { NOTICE, QUIET_LINK } from "./classes.ts";
import { LanguageSwitch } from "./LanguageSwitch.tsx";

export const REPOSITORY_URL = "https://github.com/anton-lunev/witcher-3-atlas";
export const AUTHOR_URL = "https://github.com/anton-lunev";

const LINK = `${QUIET_LINK} pointer-events-auto inline-flex min-h-6 items-center justify-center pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:px-2.5`;
// A link that follows the line's edge or plain words gives back its touch padding, so its text keeps its place.
const FLUSH = `${LINK} pointer-coarse:-ml-2.5`;

// GitHub's own mark, from Primer Octicons 19.44.0 (mark-github-16, MIT); lucide 1.x has no brand icons.
function GitHubMark(): ReactNode {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" className="size-3 shrink-0">
      <path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" />
    </svg>
  );
}

// Equal ink space above, between and below the two lines in the panel's unchanged size: 5 to 6 px
// in the desktop's 40 px, like the sides, and 12 px in the touch row's 60 px (docs/ui.md section 6.3).
const PANEL_SPACING = "w3-glass px-1.5 pt-0.5 pb-1 pointer-coarse:pt-2.25 pointer-coarse:pb-2.75";
const LINE_GAP = "mb-0.5 pointer-coarse:mb-2";
// The links keep their 24 and 44 px targets but take only their text's 16 px of the panel.
const LINK_ROW = "-my-1 pointer-coarse:-my-3.5";

// Each separator stays with the link before it, so a wrapped line never starts with one.
const GROUP = "inline-flex items-center whitespace-nowrap";

// A separator, drawn by CSS because lint keeps literal text out of JSX.
function Dot(): ReactNode {
  return <span aria-hidden="true" className="mx-1 after:content-['·']" />;
}

export function Attribution({
  className,
  glass = false,
  language = true,
  ...props
}: ComponentProps<"div"> & {
  // The floating copy sits on its own glass panel; the copies at the end of a list have none.
  readonly glass?: boolean;
  // The phone's Filters tab holds the language button itself, so its one copy has a unique name.
  readonly language?: boolean;
}): ReactNode {
  const { t } = useTranslation();
  // The About page links both in full; the agent bridge finds a link by its words, so "GitHub" here
  // would match "Source code on GitHub" there.
  const about = useRouterState({ select: (state) => state.matches.some(isAbout) });
  return (
    <div {...props} className={cn("flex flex-wrap items-end gap-2", className)}>
      {language ? <LanguageSwitch /> : null}
      <footer className={cn(NOTICE, glass && PANEL_SPACING)}>
        <span className={cn("block", glass && LINE_GAP)}>{t("about.notice")}</span>
        <span className={cn("flex flex-wrap items-center", glass && LINK_ROW)}>
          <span className={GROUP}>
            <Button render={<Link to="/about" />} className={FLUSH}>
              {t("nav.about")}
            </Button>
            {about ? null : <Dot />}
          </span>
          {about ? null : (
            <>
              <span className={GROUP}>
                <Button
                  render={<a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" />}
                  className={`${LINK} gap-1`}
                >
                  <GitHubMark />
                  {t("nav.github")}
                </Button>
                <Dot />
              </span>
              {/* Plain text flow keeps the sentence's own word space; a flex gap would replace it with a wider one. */}
              <span className="whitespace-nowrap pointer-coarse:ml-2.5">
                <Trans
                  i18nKey="about.madeBy"
                  components={{
                    author: (
                      <Button
                        render={<a href={AUTHOR_URL} target="_blank" rel="noopener noreferrer" />}
                        className={FLUSH}
                      />
                    ),
                  }}
                />
              </span>
            </>
          )}
        </span>
      </footer>
    </div>
  );
}

const isAbout = (match: { readonly routeId: string }): boolean => match.routeId === "/about";
