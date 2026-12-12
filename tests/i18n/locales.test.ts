import { Schema } from "effect";
import i18next from "i18next";
import resourcesToBackend from "i18next-resources-to-backend";
import { expect, test } from "vitest";
import { StringsFile } from "../../src/data/schema.ts";
import gameUi from "../../src/i18n/game-ui.json" with { type: "json" };
import { gameUiTexts, overlayGameUi } from "../../src/i18n/game-ui.ts";
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import ru from "../../src/i18n/locales/ru/ui.json" with { type: "json" };
import { detectLocale, isLocale, localeName } from "../../src/i18n/locales.ts";
import { defaultNS, locales } from "../../src/i18n/settings.ts";
import { catalogueLeaves } from "../../tools/i18n/catalogue.ts";
import { draftedKeys } from "../../tools/i18n/report.ts";
import { PSEUDO_LOCALE, pseudo, pseudoCatalogue } from "./pseudo.ts";

const strings = (entries: Record<string, string>, gameUi?: Record<string, string>) =>
  Schema.decodeSync(StringsFile)({
    locale: "ru",
    strings: entries,
    ...(gameUi === undefined ? {} : { gameUi }),
  });

test("the atlas ships English and Russian", () => {
  expect(locales).toEqual(["en", "ru"]);
  expect(isLocale("ru")).toBe(true);
  expect(isLocale("pl")).toBe(false);
});

test("only the first browser language decides, by its language subtag", () => {
  expect(detectLocale(["ru-RU", "en-US"], locales)).toBe("ru");
  expect(detectLocale(["RU"], locales)).toBe("ru");
  expect(detectLocale(["en-GB", "ru"], locales)).toBe("en");
  expect(detectLocale(["uk-UA", "ru-RU"], locales)).toBe("en");
  expect(detectLocale([], locales)).toBe("en");
});

test("each language is named in itself, starting with a capital", () => {
  expect(localeName("en")).toBe("English");
  expect(localeName("ru")).toBe("Русский");
});

test("Russian plural forms resolve through i18next as Intl.PluralRules does", async () => {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: "ru",
    fallbackLng: "en",
    ns: [defaultNS],
    defaultNS,
    resources: { en: { [defaultNS]: en }, ru: { [defaultNS]: ru } },
    interpolation: { escapeValue: false },
  });
  for (const [kind, one, few, many] of [
    ["sold", "торговец", "торговца", "торговцев"],
    ["found", "место", "места", "мест"],
    ["picked", "растение", "растения", "растений"],
    ["may", "возможное место", "возможных места", "возможных мест"],
    ["crafted", "рецепт", "рецепта", "рецептов"],
    ["dropped", "существо", "существа", "существ"],
    ["won", "игрок в Гвинт", "игрока в Гвинт", "игроков в Гвинт"],
  ] as const) {
    const source = (count: number) =>
      i18n.t(`items.browse.kind.${kind}`, { count, formatted: String(count) });
    expect([1, 4, 11, 21].map(source)).toEqual([`1 ${one}`, `4 ${few}`, `11 ${many}`, `21 ${one}`]);
  }
  expect(
    [1, 3, 11].map((count) => i18n.t("monster.full.places", { count, number: String(count) })),
  ).toEqual(["1 место появления", "3 места появления", "11 мест появления"]);
  for (const [count, noun] of [
    [101, "предмет"],
    [102, "предмета"],
    [111, "предметов"],
  ] as const) {
    expect(
      i18n.t("items.browse.tooMany", { count, max: "100", formatted: String(count) }),
    ).toContain(`В списке ${count} ${noun} с местом на карте.`);
  }
  const say = (count: number) => i18n.t("map.cluster.label", { count, formatted: String(count) });
  expect([1, 21, 101].map(say)).toEqual(["1 место здесь", "21 место здесь", "101 место здесь"]);
  expect([2, 4, 22].map(say)).toEqual(["2 места здесь", "4 места здесь", "22 места здесь"]);
  expect([0, 5, 11, 12, 25, 111].map(say).every((text) => text.endsWith("мест здесь"))).toBe(true);
});

test("every key of the game map is an English key without a parameter", () => {
  const english = new Map(catalogueLeaves(en));
  for (const key of Object.keys(gameUi)) {
    expect(english.has(key), key).toBe(true);
    expect(english.get(key), key).not.toContain("{{");
  }
});

test("a mapped key whose ID the strings file lacks, or holds empty, keeps the catalogue's line", () => {
  const gameUi = { "a.one": "1", "a.two": "2", "a.three": "3" };
  expect(gameUiTexts(strings({ "1": "Один", "3": "" }, gameUi))).toEqual([["a.one", "Один"]]);
});

// Another extract stage may ship the same ID, so the ID alone in `strings` proves nothing.
test("a key the extract did not verify keeps the catalogue's line even when its ID is shipped", () => {
  const file = strings({ "7": "Карта (игра)", "8": "Об игре" }, { "nav.map": "7" });
  expect(gameUiTexts(file)).toEqual([["nav.map", "Карта (игра)"]]);
  expect(gameUiTexts(strings({ "7": "Карта (игра)" }))).toEqual([]);
});

// Locales plan, section 3: a bundle added before the catalogue loads stops the backend from
// fetching it, so the overlay comes after `loadLanguages` and before `changeLanguage`.
test("the overlay after the catalogue gives the game's text for mapped keys and the catalogue's for the rest", async () => {
  const catalogues: Record<string, Record<string, unknown>> = {
    en: { nav: { map: "Map", about: "About" } },
    ru: { nav: { map: "Карта (черновик)", about: "Об атласе" } },
  };
  const i18n = i18next.createInstance();
  await i18n
    .use(resourcesToBackend((lng: string) => Promise.resolve(catalogues[lng] ?? {})))
    .init({ lng: "en", fallbackLng: "en", ns: [defaultNS], defaultNS });
  await i18n.loadLanguages("ru");
  overlayGameUi(i18n, "ru", strings({ "7": "Карта (игра)" }, { "nav.map": "7" }));
  await i18n.changeLanguage("ru");
  expect([i18n.t("nav.map"), i18n.t("nav.about")]).toEqual(["Карта (игра)", "Об атласе"]);
  await i18n.changeLanguage("en");
  expect(i18n.t("nav.map")).toBe("Map");
  await i18n.changeLanguage("ru");
  expect([i18n.t("nav.map"), i18n.t("nav.about")]).toEqual(["Карта (игра)", "Об атласе"]);
});

test("the drafted report lists every key, plural forms with their base key, not taken from the game", () => {
  const leaves = [
    ["nav.map", "Карта"],
    ["places_one", "место"],
    ["places_few", "места"],
    ["nav.about", "Об атласе"],
  ] as const;
  expect(draftedKeys(leaves, { "nav.map": 1, places: 2 })).toEqual(["nav.about"]);
  expect(draftedKeys(catalogueLeaves(ru), gameUi)).toHaveLength(
    catalogueLeaves(ru).length - Object.keys(gameUi).length,
  );
});

test("the pseudo-locale pads by 40 % and at least five characters, keeps placeholders and never ships", () => {
  expect(locales).not.toContain(PSEUDO_LOCALE);
  expect(isLocale(PSEUDO_LOCALE)).toBe(false);
  expect(pseudo("Show all")).toBe("[Šĥöŵ åļļ ···]");
  expect(pseudo("Items")).toBe("[Îţémš ···]");
  const leaves = new Map(catalogueLeaves(pseudoCatalogue()));
  for (const [key, english] of catalogueLeaves(en)) {
    const padded = leaves.get(key) ?? "";
    expect(padded.match(/\{\{\w+\}\}/gu) ?? []).toEqual(english.match(/\{\{\w+\}\}/gu) ?? []);
    // Values filled in at run time and markup are not padded; the catalogue's own text is.
    const own = (text: string) => text.replaceAll(/\{\{\w+\}\}|<[^>]+>/gu, "").length;
    expect(own(padded)).toBeGreaterThanOrEqual(Math.floor(own(english) * 1.35));
  }
});
