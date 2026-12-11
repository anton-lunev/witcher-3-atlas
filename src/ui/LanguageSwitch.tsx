import { RegistryContext, useAtomSet } from "@effect/atom-react";
import {
  Menu,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { type ReactNode, use } from "react";
import { useTranslation } from "react-i18next";
import { isLocale, localeName } from "../i18n/locales.ts";
import { defaultLocale, locales } from "../i18n/settings.ts";
import { applyLocale } from "../i18n/switch-locale.ts";
import { localeAtom } from "../state/preferences.ts";
import { QUIET_LINK } from "./classes.ts";

// Each language is named in itself, so someone who cannot read the page still finds theirs
// (locales plan, section 6).
export function LanguageSwitch(): ReactNode {
  const { t, i18n } = useTranslation();
  const registry = use(RegistryContext);
  const storeLocale = useAtomSet(localeAtom);
  const current = isLocale(i18n.language) ? i18n.language : defaultLocale;
  const choose = async (tag: string) => {
    if (!isLocale(tag) || tag === current) return;
    await applyLocale(registry, tag);
    storeLocale(tag);
  };
  return (
    <Menu>
      <MenuTrigger
        aria-label={t("language.choose", { name: localeName(current) })}
        className={`${QUIET_LINK} pointer-events-auto ml-1 inline-flex min-h-6 items-center justify-center gap-0.5 no-underline pointer-coarse:min-h-11 pointer-coarse:min-w-11`}
      >
        <span lang={current} className="underline">
          {localeName(current)}
        </span>
        <ChevronDownIcon aria-hidden="true" className="size-3 shrink-0" />
      </MenuTrigger>
      <MenuContent
        aria-label={t("language.heading")}
        align="start"
        side="top"
        sideOffset={4}
        className="pointer-events-auto z-30 w3-frame w3-glass p-1"
      >
        <MenuRadioGroup name="language" value={current} onValueChange={(tag) => void choose(tag)}>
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
  );
}
