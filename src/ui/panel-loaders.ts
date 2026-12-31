// Keep these imports out of the shared page shell. Only the region's panels request them.
export { loadFiltersTab as loadFilters } from "./filters-loader.ts";
export const loadGwent = () => import("../gwent/GwentChecklist.tsx");
export const loadJournal = () => import("../quests/QuestPanel.tsx");
export const loadProgressSettings = () => import("./ProgressSettings.tsx");
export const loadBestiary = () => import("../monsters/BestiaryBrowser.tsx");
export const loadGuide = () => import("../seo/SeoArticle.tsx");
export const loadCards = () => import("./lazy-cards.ts");
export const loadItemSources = () => import("../items/lazy-sources.ts");
export const loadMonsterView = () => import("../monsters/MonsterView.tsx");
export const loadEntryDialog = () => import("../seo/EntryDialog.tsx");
export const loadQuestTracker = () => import("../quests/QuestTracker.tsx");
export const loadSearchBox = () => import("./SearchBox.tsx");
