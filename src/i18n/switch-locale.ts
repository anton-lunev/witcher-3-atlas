import { Effect, Option, Schema } from "effect";
import { AtomRegistry } from "effect/reactivity";
import { activeLocaleAtom, DEFAULT_LOCALE, stringsAtom } from "../data/atlas-data.ts";
import { LocaleTag, type StringsFile } from "../data/schema.ts";
import { loadLocaleFont } from "../fonts.ts";
import { overlayGameUi } from "./game-ui.ts";
import i18n from "./i18n.ts";
import type { Locale } from "./locales.ts";
import { defaultLocale } from "./settings.ts";

const toLocaleTag = Schema.decodeSync(LocaleTag);

// Undefined when the extract has no strings file for the locale, or it fails to load.
const loadStrings = (
  registry: AtomRegistry.AtomRegistry,
  locale: LocaleTag,
): Promise<StringsFile | undefined> =>
  Effect.runPromise(
    AtomRegistry.getResult(registry, stringsAtom(locale), { suspendOnWaiting: true }).pipe(
      Effect.option,
      Effect.map(Option.getOrUndefined),
    ),
  );

// Only the latest request may change the language: an earlier one that lands later is dropped.
let latest = 0;

// Everything the locale needs loads first, so the interface and the game text change together and
// the map never draws a label before its face (locales plan, section 6). Stores nothing. False when
// a later request superseded this one; a failure leaves the language as it was.
export async function applyLocale(
  registry: AtomRegistry.AtomRegistry,
  tag: Locale,
): Promise<boolean> {
  const request = ++latest;
  const locale = toLocaleTag(tag);
  const english = tag === defaultLocale;
  let strings: StringsFile | undefined;
  try {
    [, , strings] = await Promise.all([
      loadLocaleFont(tag),
      i18n.loadLanguages(tag),
      english ? undefined : loadStrings(registry, locale),
    ]);
  } catch (error) {
    if (request !== latest) return false;
    throw error;
  }
  if (request !== latest) return false;
  if (strings !== undefined) overlayGameUi(i18n, tag, strings);
  // The game text and the interface change in the same task, so no frame mixes two languages.
  registry.set(activeLocaleAtom, english || strings !== undefined ? locale : DEFAULT_LOCALE);
  document.documentElement.lang = tag;
  await i18n.changeLanguage(tag);
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  const title = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (manifest) manifest.href = tag === "ru" ? "/ru/manifest.webmanifest" : "/manifest.webmanifest";
  if (title) title.content = i18n.t("app.shortName");
  return request === latest;
}
