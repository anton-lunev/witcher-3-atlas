import { RegistryContext, useAtomSet } from "@effect/atom-react";
import { useRouter } from "@tanstack/react-router";
import {
  Menu,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { CheckIcon, ChevronDownIcon, GlobeIcon } from "lucide-react";
import { type ReactNode, use, useState } from "react";
import { useTranslation } from "react-i18next";
import { isLocale, type Locale, localeName } from "../i18n/locales.ts";
import { defaultLocale, locales } from "../i18n/settings.ts";
import { applyLocale } from "../i18n/switch-locale.ts";
import { localeAtom } from "../state/preferences.ts";
import { QUIET_LINK } from "./classes.ts";

const NOTICE_TRIGGER = `${QUIET_LINK} ml-1 inline-flex min-h-6 items-center justify-center gap-0.5 no-underline pointer-coarse:min-h-11 pointer-coarse:min-w-11`;

// Named in itself with a globe, so a reader of another language finds it (locales plan §6); below
// 64 rem the Filters tab holds it as a button (`triggerClassName`).
export function LanguageSwitch(props: {
  readonly triggerClassName?: string | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const registry = use(RegistryContext);
  const router = useRouter();
  const storeLocale = useAtomSet(localeAtom);
  const current = isLocale(i18n.language) ? i18n.language : defaultLocale;
  // The last pick shows at once, while its strings load; a pick back to the current language still
  // cancels a pending one.
  const [pending, setPending] = useState<Locale>();
  const [failed, setFailed] = useState(false);
  const shown = pending ?? current;
  const choose = async (tag: string) => {
    if (!isLocale(tag) || tag === shown) return;
    setPending(tag);
    setFailed(false);
    try {
      if (!(await applyLocale(registry, tag))) return;
      storeLocale(tag);
      // Router navigation skips a change to just the rewritten public URL.
      const next = router.buildLocation({ to: ".", search: true, params: true, hash: true });
      router.history.replace(next.publicHref, router.history.location.state);
    } catch {
      setFailed(true);
    }
    setPending(undefined);
  };
  return (
    <>
      <Menu>
        <MenuTrigger
          aria-label={t("language.choose", { name: localeName(shown) })}
          aria-busy={pending !== undefined}
          className={`${props.triggerClassName ?? NOTICE_TRIGGER} pointer-events-auto aria-busy:text-w3-muted`}
        >
          {props.triggerClassName === undefined ? (
            <>
              {/* The globe sits in the text's own line: as a flex item of its own it would take the
              trigger's baseline from the notice's text line, 2 px off. */}
              <span>
                <GlobeIcon aria-hidden="true" className="mr-0.5 inline size-3 align-text-bottom" />
                <span lang={shown} className="underline">
                  {localeName(shown)}
                </span>
              </span>
              <ChevronDownIcon aria-hidden="true" className="size-3 shrink-0" />
            </>
          ) : (
            <GlobeIcon aria-hidden="true" className="size-5" />
          )}
        </MenuTrigger>
        <MenuContent
          aria-label={t("language.heading")}
          align="start"
          side="top"
          sideOffset={4}
          className="pointer-events-auto z-30 w3-frame w3-glass p-1"
        >
          <MenuRadioGroup name="language" value={shown} onValueChange={(tag) => void choose(tag)}>
            {locales.map((tag) => (
              <MenuRadioItem
                key={tag}
                value={tag}
                lang={tag}
                closeOnSelect
                className="flex min-h-8 cursor-pointer items-center gap-2.5 px-2.5 text-w3-text transition-colors ease-out w3-type-row hover:text-w3-bright data-[highlighted]:bg-w3-row-hover data-[highlighted]:text-w3-bright pointer-coarse:min-h-11"
              >
                <span className="flex-1">{localeName(tag)}</span>
                <MenuItemIndicator>
                  <CheckIcon aria-hidden="true" className="size-4 shrink-0" />
                </MenuItemIndicator>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      {failed && (
        <span role="status" className="pointer-events-auto ml-1 text-w3-muted">
          {t("language.failed")}
        </span>
      )}
    </>
  );
}
