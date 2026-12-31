import {
  ContainersFile,
  FeaturesFile,
  HerbsFile,
  InteriorIndex,
  MerchantsFile,
  PinSymbolsFile,
  QuestIndex,
  StringsFile,
} from "./schema.ts";

type Obj = Record<string, unknown>;

const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStr = (value: unknown): value is string => typeof value === "string";
const isFiniteNum = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value);
const isNat = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isPosInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

// Mirrors StringId (/^[0-9]+$/) without regex engine overhead across tens of thousands of keys.
const isStringId = (value: unknown): value is string => {
  if (typeof value !== "string" || value.length === 0) return false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 48 || code > 57) return false;
  }
  return true;
};

const hasKey = (obj: Obj, key: string): boolean => Object.hasOwn(obj, key);
// JSON.parse produces plain objects whose prototype has no enumerable keys, so counting with
// for..in avoids allocating an Object.keys array for every nested point and record.
const exactKeys = (obj: Obj, count: number): boolean => {
  let n = 0;
  for (const _ in obj) n++;
  return n === count;
};

const isArrayOf = <T>(value: unknown, check: (item: unknown) => item is T): value is Array<T> => {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i++) if (!check(value[i])) return false;
  return true;
};

const isNonEmptyArrayOf = <T>(
  value: unknown,
  check: (item: unknown) => item is T,
): value is Array<T> => Array.isArray(value) && value.length > 0 && isArrayOf(value, check);

const isExpansion = (value: unknown): boolean =>
  value === "base" || value === "hearts-of-stone" || value === "blood-and-wine";

const isWorldPoint = (value: unknown): boolean =>
  isObj(value) && exactKeys(value, 2) && isFiniteNum(value["x"]) && isFiniteNum(value["y"]);

const isWorldPosition = (value: unknown): boolean =>
  isObj(value) &&
  exactKeys(value, 3) &&
  isFiniteNum(value["x"]) &&
  isFiniteNum(value["y"]) &&
  isFiniteNum(value["z"]);

const isSourceRef = (value: unknown): boolean =>
  isObj(value) &&
  exactKeys(value, 4) &&
  isStr(value["bundle"]) &&
  isStr(value["depotPath"]) &&
  isNat(value["recordIndex"]) &&
  isStr(value["contentHash"]);

const isSourceFile = (value: unknown): boolean =>
  isObj(value) &&
  exactKeys(value, 3) &&
  isStr(value["bundle"]) &&
  isStr(value["depotPath"]) &&
  isStr(value["contentHash"]);

const isCountRange = (value: unknown): boolean =>
  isObj(value) && exactKeys(value, 2) && isInt(value["min"]) && isInt(value["max"]);

const isFloorRef = (value: unknown): boolean =>
  isObj(value) && exactKeys(value, 2) && isStr(value["interior"]) && isStr(value["floor"]);

function isStringsFile(value: unknown): boolean {
  if (!isObj(value) || !isStr(value["locale"])) return false;
  const strings = value["strings"];
  if (!isObj(strings)) return false;
  for (const key in strings) {
    if (!hasKey(strings, key) || !isStringId(key) || !isStr(strings[key])) return false;
  }
  let keys = 2;
  if (hasKey(value, "gameUi")) {
    keys++;
    const gameUi = value["gameUi"];
    if (!isObj(gameUi)) return false;
    for (const key in gameUi) {
      if (!hasKey(gameUi, key) || !isStringId(gameUi[key])) return false;
    }
  }
  return exactKeys(value, keys);
}

function isFeature(value: unknown): boolean {
  if (
    !isObj(value) ||
    !isStr(value["id"]) ||
    !isStr(value["sourceTag"]) ||
    !isStr(value["kind"]) ||
    !isStr(value["pinType"]) ||
    !isWorldPosition(value["position"]) ||
    !isExpansion(value["expansion"]) ||
    !isSourceRef(value["source"])
  )
    return false;
  let keys = 7;
  if (hasKey(value, "teleportPosition")) {
    keys++;
    if (!isWorldPosition(value["teleportPosition"])) return false;
  }
  if (hasKey(value, "nameStringId")) {
    keys++;
    if (!isStringId(value["nameStringId"])) return false;
  }
  if (hasKey(value, "descriptionStringId")) {
    keys++;
    if (!isStringId(value["descriptionStringId"])) return false;
  }
  if (hasKey(value, "floorId")) {
    keys++;
    if (!isStr(value["floorId"])) return false;
  }
  if (hasKey(value, "pairedMerchants")) {
    keys++;
    if (!isArrayOf(value["pairedMerchants"], isStr)) return false;
  }
  return exactKeys(value, keys);
}

function isFeaturesFile(value: unknown): boolean {
  if (!isObj(value) || !exactKeys(value, 2) || !isStr(value["region"])) return false;
  const features = value["features"];
  if (!Array.isArray(features)) return false;
  for (let i = 0; i < features.length; i++) if (!isFeature(features[i])) return false;
  return true;
}

const CONTAINER_KINDS = new Set([
  "chest",
  "barrel",
  "sack",
  "crate",
  "corpse",
  "hollow-tree",
  "beehive",
  "other",
]);
const CONTAINER_FLAGS = new Set(["quest-layer", "hidden-at-start", "locked", "looting-disabled"]);

function isLootParam(value: unknown): boolean {
  if (!isObj(value) || typeof value["alwaysPresent"] !== "boolean") return false;
  const tables = value["tables"];
  if (!Array.isArray(tables)) return false;
  for (let i = 0; i < tables.length; i++) {
    const entry = tables[i];
    if (!isObj(entry) || !isStr(entry["table"])) return false;
    let tKeys = 1;
    if (hasKey(entry, "chance")) {
      tKeys++;
      if (!isFiniteNum(entry["chance"])) return false;
    }
    if (!exactKeys(entry, tKeys)) return false;
  }
  let keys = 2;
  if (hasKey(value, "use")) {
    keys++;
    if (!isCountRange(value["use"])) return false;
  }
  return exactKeys(value, keys);
}

function isContainerTemplate(value: unknown): boolean {
  if (!isObj(value) || !isStr(value["path"])) return false;
  const params = value["params"];
  if (!Array.isArray(params)) return false;
  for (let i = 0; i < params.length; i++) if (!isLootParam(params[i])) return false;
  let keys = 2;
  if (hasKey(value, "pick")) {
    keys++;
    if (!isCountRange(value["pick"])) return false;
  }
  if (hasKey(value, "nameStringId")) {
    keys++;
    if (!isStringId(value["nameStringId"])) return false;
  }
  return exactKeys(value, keys);
}

function isNotableRule(value: unknown): boolean {
  if (!isObj(value)) return false;
  const tag = value["_tag"];
  if (tag === "TreasureHunt") return exactKeys(value, 1);
  if (tag === "PinnedByGame") {
    return exactKeys(value, 3) && isStr(value["featureId"]) && isFiniteNum(value["distance"]);
  }
  if (tag === "GuaranteedTreasure") {
    if (!exactKeys(value, 2)) return false;
    const entries = value["entries"];
    if (!Array.isArray(entries) || entries.length === 0) return false;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!isObj(entry) || !exactKeys(entry, 2) || !isStr(entry["table"]) || !isStr(entry["item"]))
        return false;
    }
    return true;
  }
  return false;
}

function isContainersFile(value: unknown): boolean {
  if (!isObj(value) || !isStr(value["region"])) return false;
  const layers = value["layers"];
  const templates = value["templates"];
  const floors = value["floors"];
  const containers = value["containers"];
  if (
    !Array.isArray(layers) ||
    !Array.isArray(templates) ||
    !Array.isArray(floors) ||
    !Array.isArray(containers)
  )
    return false;
  let keys = 5;
  if (hasKey(value, "total")) {
    keys++;
    if (!isNat(value["total"])) return false;
  }
  if (!exactKeys(value, keys)) return false;
  for (let i = 0; i < layers.length; i++) if (!isSourceFile(layers[i])) return false;
  for (let i = 0; i < templates.length; i++) if (!isContainerTemplate(templates[i])) return false;
  for (let i = 0; i < floors.length; i++) if (!isFloorRef(floors[i])) return false;
  const layerCount = layers.length;
  const templateCount = templates.length;
  const floorCount = floors.length;
  for (let i = 0; i < containers.length; i++) {
    const c = containers[i];
    if (
      !isObj(c) ||
      !isStr(c["id"]) ||
      !isStr(c["className"]) ||
      !isStr(c["kind"]) ||
      !CONTAINER_KINDS.has(c["kind"]) ||
      !isWorldPosition(c["position"]) ||
      !isNat(c["template"]) ||
      c["template"] >= templateCount
    )
      return false;
    const source = c["source"];
    if (
      !isObj(source) ||
      !exactKeys(source, 2) ||
      !isNat(source["layer"]) ||
      source["layer"] >= layerCount ||
      !isNat(source["chunk"])
    )
      return false;
    let cKeys = 6;
    if (hasKey(c, "sourceTag")) {
      cKeys++;
      if (!isStr(c["sourceTag"])) return false;
    }
    if (hasKey(c, "pick")) {
      cKeys++;
      if (!isCountRange(c["pick"])) return false;
    }
    if (hasKey(c, "placed")) {
      cKeys++;
      if (!isNonEmptyArrayOf(c["placed"], isStr)) return false;
    }
    if (hasKey(c, "notable")) {
      cKeys++;
      const notable = c["notable"];
      if (!Array.isArray(notable) || notable.length === 0) return false;
      for (let j = 0; j < notable.length; j++) if (!isNotableRule(notable[j])) return false;
    }
    if (hasKey(c, "badges")) {
      cKeys++;
      const badges = c["badges"];
      if (!Array.isArray(badges) || badges.length === 0) return false;
      for (let j = 0; j < badges.length; j++) {
        if (badges[j] !== "quest" && badges[j] !== "relic") return false;
      }
    }
    if (hasKey(c, "flags")) {
      cKeys++;
      const flags = c["flags"];
      if (!Array.isArray(flags) || flags.length === 0) return false;
      for (let j = 0; j < flags.length; j++) {
        if (!isStr(flags[j]) || !CONTAINER_FLAGS.has(flags[j])) return false;
      }
    }
    if (hasKey(c, "key")) {
      cKeys++;
      if (!isStr(c["key"])) return false;
    }
    let factOnOpen: string | undefined;
    if (hasKey(c, "factOnOpen")) {
      cKeys++;
      if (!isStr(c["factOnOpen"])) return false;
      factOnOpen = c["factOnOpen"];
    }
    if (hasKey(c, "openedFact")) {
      cKeys++;
      const opened = c["openedFact"];
      if (!isStr(opened) || opened.length === 0 || opened !== factOnOpen || opened === "None")
        return false;
    }
    if (hasKey(c, "floor")) {
      cKeys++;
      if (!isNat(c["floor"]) || c["floor"] >= floorCount) return false;
    }
    if (hasKey(c, "pins")) {
      cKeys++;
      if (!isNonEmptyArrayOf(c["pins"], isStr)) return false;
    }
    if (hasKey(c, "expansion")) {
      cKeys++;
      if (!isExpansion(c["expansion"])) return false;
    }
    if (!exactKeys(c, cKeys)) return false;
  }
  return true;
}

const FACT_OPS = new Set(["=", "!=", "<", "<=", ">", ">="]);
const CRAFTSMAN_TYPES = new Set(["Undefined", "Smith", "Armorer", "Crafter", "Enchanter"]);
const CRAFTSMAN_LEVELS = new Set([
  "Undefined",
  "Journeyman",
  "Master",
  "GrandMaster",
  "ArchMaster",
]);
const MERCHANT_FUNDS = new Set(["Unlimited", "Rich", "Avg", "Poor", "RichQuickStart", "Broke"]);

function isMerchantLocation(value: unknown): boolean {
  if (!isObj(value)) return false;
  switch (value["_tag"]) {
    case "ActionPoint": {
      if (
        !isWorldPosition(value["position"]) ||
        !isStr(value["layer"]) ||
        (value["schedule"] !== "day" && value["schedule"] !== "night")
      )
        return false;
      let keys = 4;
      if (hasKey(value, "tag")) {
        keys++;
        if (!isStr(value["tag"])) return false;
      }
      return exactKeys(value, keys);
    }
    case "Cached":
      return exactKeys(value, 3) && isWorldPosition(value["position"]) && isStr(value["phase"]);
    case "EncounterArea":
      return exactKeys(value, 2) && isWorldPosition(value["centre"]);
    case "Unresolved": {
      if (value["reason"] !== "tag-not-placed" && value["reason"] !== "no-position") return false;
      let keys = 2;
      if (hasKey(value, "tag")) {
        keys++;
        if (!isStr(value["tag"])) return false;
      }
      return exactKeys(value, keys);
    }
    default:
      return false;
  }
}

function isMerchantCondition(value: unknown): boolean {
  if (!isObj(value)) return false;
  switch (value["_tag"]) {
    case "Fact":
      return (
        exactKeys(value, 4) &&
        isStr(value["fact"]) &&
        isStr(value["operator"]) &&
        FACT_OPS.has(value["operator"]) &&
        isInt(value["value"])
      );
    case "EncounterPhase": {
      if (typeof value["first"] !== "boolean") return false;
      let keys = 2;
      if (hasKey(value, "phase")) {
        keys++;
        if (!isStr(value["phase"])) return false;
      }
      return exactKeys(value, keys);
    }
    case "StoryPhase":
      return exactKeys(value, 2) && isStr(value["phase"]);
    case "CreatureGroup":
      return exactKeys(value, 2) && isStr(value["group"]);
    case "HiddenLayer":
      return exactKeys(value, 2) && isStr(value["layer"]);
    case "DisabledEncounter":
      return exactKeys(value, 1);
    case "Other":
      return exactKeys(value, 2) && isStr(value["className"]);
    default:
      return false;
  }
}

const isMerchantInterior = (value: unknown): boolean =>
  isObj(value) && exactKeys(value, 2) && isStr(value["instanceId"]) && isStr(value["floorId"]);

function isMerchantSource(value: unknown): boolean {
  if (!isObj(value)) return false;
  if (value["_tag"] === "Encounter") {
    if (
      !isStr(value["bundle"]) ||
      !isStr(value["depotPath"]) ||
      !isNat(value["chunk"]) ||
      !isStr(value["definition"])
    )
      return false;
    let keys = 5;
    if (hasKey(value, "spawnTree")) {
      keys++;
      if (!isStr(value["spawnTree"])) return false;
    }
    return exactKeys(value, keys);
  }
  if (value["_tag"] === "Community") {
    return (
      exactKeys(value, 5) &&
      isStr(value["bundle"]) &&
      isStr(value["depotPath"]) &&
      isNat(value["entry"]) &&
      isNat(value["entity"])
    );
  }
  return false;
}

const isAvailability = (value: unknown): boolean => value === "new-game" || value === "story";

function isMerchantPhase(value: unknown): boolean {
  if (
    !isObj(value) ||
    !isMerchantLocation(value["location"]) ||
    !isAvailability(value["availability"]) ||
    !isMerchantSource(value["source"])
  )
    return false;
  const conditions = value["conditions"];
  if (!Array.isArray(conditions)) return false;
  for (let i = 0; i < conditions.length; i++) if (!isMerchantCondition(conditions[i])) return false;
  let keys = 4;
  if (hasKey(value, "interior")) {
    keys++;
    if (!isMerchantInterior(value["interior"])) return false;
  }
  return exactKeys(value, keys);
}

function isMerchantsFile(value: unknown): boolean {
  if (!isObj(value) || !exactKeys(value, 3) || !isStr(value["region"])) return false;
  const pinTypes = value["pinTypes"];
  const merchants = value["merchants"];
  if (!Array.isArray(pinTypes) || !Array.isArray(merchants)) return false;
  for (let i = 0; i < pinTypes.length; i++) {
    const pt = pinTypes[i];
    if (!isObj(pt) || !isStr(pt["pinType"])) return false;
    let keys = 1;
    if (hasKey(pt, "nameStringId")) {
      keys++;
      if (!isStringId(pt["nameStringId"])) return false;
    }
    if (hasKey(pt, "descriptionStringId")) {
      keys++;
      if (!isStringId(pt["descriptionStringId"])) return false;
    }
    if (!exactKeys(pt, keys)) return false;
  }
  for (let i = 0; i < merchants.length; i++) {
    const m = merchants[i];
    if (
      !isObj(m) ||
      !isStr(m["id"]) ||
      !isStr(m["template"]) ||
      !isStr(m["pinType"]) ||
      !isNonEmptyArrayOf(m["pinTypes"], isStr) ||
      !isArrayOf(m["stock"], isStr) ||
      !isStr(m["funds"]) ||
      !MERCHANT_FUNDS.has(m["funds"]) ||
      !isExpansion(m["expansion"]) ||
      !isMerchantLocation(m["location"]) ||
      !isAvailability(m["availability"]) ||
      !isMerchantSource(m["source"])
    )
      return false;
    const craftsman = m["craftsman"];
    const conditions = m["conditions"];
    const alternatives = m["alternatives"];
    if (!Array.isArray(craftsman) || !Array.isArray(conditions) || !Array.isArray(alternatives))
      return false;
    for (let j = 0; j < craftsman.length; j++) {
      const c = craftsman[j];
      if (
        !isObj(c) ||
        !exactKeys(c, 2) ||
        !isStr(c["type"]) ||
        !CRAFTSMAN_TYPES.has(c["type"]) ||
        !isStr(c["level"]) ||
        !CRAFTSMAN_LEVELS.has(c["level"])
      )
        return false;
    }
    for (let j = 0; j < conditions.length; j++)
      if (!isMerchantCondition(conditions[j])) return false;
    for (let j = 0; j < alternatives.length; j++)
      if (!isMerchantPhase(alternatives[j])) return false;
    let mKeys = 13;
    if (hasKey(m, "nameStringId")) {
      mKeys++;
      if (!isStringId(m["nameStringId"])) return false;
    }
    if (hasKey(m, "interior")) {
      mKeys++;
      if (!isMerchantInterior(m["interior"])) return false;
    }
    if (!exactKeys(m, mKeys)) return false;
  }
  return true;
}

const isFloorImage = (value: unknown): boolean =>
  isObj(value) &&
  exactKeys(value, 3) &&
  isStr(value["path"]) &&
  isPosInt(value["width"]) &&
  isPosInt(value["height"]);

function isInteriorFloor(value: unknown): boolean {
  if (
    !isObj(value) ||
    !isStr(value["id"]) ||
    !isStr(value["name"]) ||
    !isWorldPoint(value["centre"]) ||
    !isFiniteNum(value["yaw"]) ||
    !isFiniteNum(value["metresPerPixel"]) ||
    !isFiniteNum(value["minZ"]) ||
    !isFiniteNum(value["maxZ"])
  )
    return false;
  const footprint = value["footprint"];
  if (!Array.isArray(footprint)) return false;
  for (let i = 0; i < footprint.length; i++) if (!isWorldPoint(footprint[i])) return false;
  let keys = 8;
  if (hasKey(value, "image")) {
    keys++;
    if (!isFloorImage(value["image"])) return false;
  }
  if (hasKey(value, "level")) {
    keys++;
    if (!isNat(value["level"])) return false;
  }
  return exactKeys(value, keys);
}

function isInteriorIndex(value: unknown): boolean {
  if (!isObj(value) || !isStr(value["region"])) return false;
  const interiors = value["interiors"];
  if (!Array.isArray(interiors)) return false;
  let keys = 2;
  if (hasKey(value, "levelImages")) {
    keys++;
    const levelImages = value["levelImages"];
    if (!Array.isArray(levelImages)) return false;
    for (let i = 0; i < levelImages.length; i++) {
      const img = levelImages[i];
      if (
        !isObj(img) ||
        !exactKeys(img, 5) ||
        !isStr(img["interior"]) ||
        !isNat(img["level"]) ||
        !isFloorImage(img["image"]) ||
        !isWorldPoint(img["centre"]) ||
        !isFiniteNum(img["metresPerPixel"])
      )
        return false;
    }
  }
  if (!exactKeys(value, keys)) return false;
  for (let i = 0; i < interiors.length; i++) {
    const interior = interiors[i];
    if (
      !isObj(interior) ||
      !exactKeys(interior, 9) ||
      !isStr(interior["id"]) ||
      (interior["kind"] !== "entity" && interior["kind"] !== "component") ||
      !isArrayOf(interior["tags"], isStr) ||
      !isWorldPosition(interior["position"]) ||
      !isExpansion(interior["expansion"]) ||
      !isSourceRef(interior["source"])
    )
      return false;
    const evidence = interior["evidence"];
    if (
      !isObj(evidence) ||
      !exactKeys(evidence, 3) ||
      (evidence["placement"] !== "entity-position" &&
        evidence["placement"] !== "component-position") ||
      (evidence["footprint"] !== "stored" && evidence["footprint"] !== "computed") ||
      evidence["entrances"] !== "position"
    )
      return false;
    const floors = interior["floors"];
    const entrances = interior["entrances"];
    if (!Array.isArray(floors) || !Array.isArray(entrances)) return false;
    for (let j = 0; j < floors.length; j++) if (!isInteriorFloor(floors[j])) return false;
    for (let j = 0; j < entrances.length; j++) {
      const e = entrances[j];
      if (
        !isObj(e) ||
        !exactKeys(e, 5) ||
        !isStr(e["featureId"]) ||
        !isStr(e["floorId"]) ||
        !isWorldPosition(e["position"]) ||
        (e["link"] !== "inside" && e["link"] !== "nearest") ||
        !isFiniteNum(e["distance"])
      )
        return false;
    }
  }
  return true;
}

const QUEST_TYPES = new Set(["main", "secondary", "contract", "treasure-hunt"]);
const QUEST_JOINS = new Set([
  "layer-entity",
  "cooked-quest-pin",
  "community",
  "community-phase",
  "container",
]);
const QUEST_UNRESOLVED = new Set(["no-map-pin", "no-tag", "other-region", "not-found"]);
const QUEST_MARKERS = new Set([
  "notice-board",
  "quest-available",
  "readable",
  "trigger-area",
  "conversation",
]);
const QUEST_START_PINS = new Set(["QuestAvailable", "QuestAvailableHoS", "QuestAvailableBaW"]);

const isQuestBlockRef = (value: unknown): boolean =>
  isObj(value) &&
  exactKeys(value, 3) &&
  isStr(value["bundle"]) &&
  isStr(value["depotPath"]) &&
  isNat(value["index"]);

const isQuestEvidence = (value: unknown): boolean =>
  isObj(value) &&
  exactKeys(value, 4) &&
  isStr(value["join"]) &&
  QUEST_JOINS.has(value["join"]) &&
  isStr(value["bundle"]) &&
  isStr(value["depotPath"]) &&
  isNat(value["index"]);

function isDirectLocation(value: unknown): boolean {
  if (!isObj(value)) return false;
  switch (value["_tag"]) {
    case "Point": {
      if (
        !isStr(value["tag"]) ||
        !isWorldPosition(value["position"]) ||
        !isQuestEvidence(value["evidence"])
      )
        return false;
      let keys = 4;
      if (hasKey(value, "featureId")) {
        keys++;
        if (!isStr(value["featureId"])) return false;
      }
      if (hasKey(value, "floorId")) {
        keys++;
        if (!isStr(value["floorId"])) return false;
      }
      return exactKeys(value, keys);
    }
    case "SearchArea": {
      if (
        !isStr(value["tag"]) ||
        !isWorldPosition(value["centre"]) ||
        !isFiniteNum(value["radius"]) ||
        !isQuestEvidence(value["evidence"])
      )
        return false;
      let keys = 5;
      if (hasKey(value, "floorId")) {
        keys++;
        if (!isStr(value["floorId"])) return false;
      }
      return exactKeys(value, keys);
    }
    case "MobileTarget": {
      if (!exactKeys(value, 4) || !isStr(value["entityTag"])) return false;
      const positions = value["knownPositions"];
      const evidence = value["evidence"];
      if (!Array.isArray(positions) || !Array.isArray(evidence)) return false;
      for (let i = 0; i < positions.length; i++) if (!isWorldPosition(positions[i])) return false;
      for (let i = 0; i < evidence.length; i++) if (!isQuestEvidence(evidence[i])) return false;
      return true;
    }
    case "Unresolved": {
      if (!isStr(value["reason"]) || !QUEST_UNRESOLVED.has(value["reason"])) return false;
      let keys = 2;
      if (hasKey(value, "tag")) {
        keys++;
        if (!isStr(value["tag"])) return false;
      }
      return exactKeys(value, keys);
    }
    default:
      return false;
  }
}

function isQuestLocation(value: unknown): boolean {
  if (!isObj(value)) return false;
  if (value["_tag"] === "ConditionalTarget") {
    return (
      exactKeys(value, 3) &&
      value["condition"] === "disabled-at-start" &&
      isDirectLocation(value["target"])
    );
  }
  return isDirectLocation(value);
}

function isQuestStart(value: unknown): boolean {
  if (
    !isObj(value) ||
    !isStr(value["marker"]) ||
    !QUEST_MARKERS.has(value["marker"]) ||
    !isQuestBlockRef(value["graph"]) ||
    !isQuestLocation(value["location"])
  )
    return false;
  let keys = 3;
  if (hasKey(value, "pin")) {
    keys++;
    if (!isStr(value["pin"]) || !QUEST_START_PINS.has(value["pin"])) return false;
  }
  if (hasKey(value, "attribution")) {
    keys++;
    if (value["attribution"] !== "playing-graph" && value["attribution"] !== "quest-code")
      return false;
  }
  if (hasKey(value, "phase")) {
    keys++;
    const phase = value["phase"];
    if (
      !isObj(phase) ||
      !isStr(phase["name"]) ||
      (phase["rule"] !== "graph-setter" && phase["rule"] !== "community-default")
    )
      return false;
    let pKeys = 2;
    if (hasKey(phase, "setter")) {
      pKeys++;
      if (!isQuestBlockRef(phase["setter"])) return false;
    }
    if (!exactKeys(phase, pKeys)) return false;
  }
  return exactKeys(value, keys);
}

function isQuestObjective(value: unknown): boolean {
  if (
    !isObj(value) ||
    !isStr(value["id"]) ||
    !isNat(value["order"]) ||
    !isNat(value["stage"]) ||
    !isStringId(value["textStringId"])
  )
    return false;
  const locations = value["locations"];
  if (!Array.isArray(locations)) return false;
  for (let i = 0; i < locations.length; i++) if (!isQuestLocation(locations[i])) return false;
  let keys = 5;
  if (hasKey(value, "branch")) {
    keys++;
    if (!isInt(value["branch"])) return false;
  }
  if (hasKey(value, "count")) {
    keys++;
    if (!isNat(value["count"])) return false;
  }
  if (hasKey(value, "playOrder")) {
    keys++;
    if (!isNat(value["playOrder"])) return false;
  }
  if (hasKey(value, "orderUnknown")) {
    keys++;
    if (value["orderUnknown"] !== true) return false;
  }
  return exactKeys(value, keys);
}

function isQuestIndex(value: unknown): boolean {
  if (!isObj(value) || !isStr(value["region"])) return false;
  const quests = value["quests"];
  if (!Array.isArray(quests)) return false;
  let keys = 2;
  if (hasKey(value, "levelLabelStringId")) {
    keys++;
    if (!isStringId(value["levelLabelStringId"])) return false;
  }
  if (!exactKeys(value, keys)) return false;
  for (let i = 0; i < quests.length; i++) {
    const q = quests[i];
    if (
      !isObj(q) ||
      !isStr(q["id"]) ||
      !isStr(q["type"]) ||
      !QUEST_TYPES.has(q["type"]) ||
      !isStringId(q["titleStringId"]) ||
      !isExpansion(q["expansion"])
    )
      return false;
    const journal = q["journal"];
    if (
      !isObj(journal) ||
      !exactKeys(journal, 2) ||
      !isStr(journal["bundle"]) ||
      !isStr(journal["depotPath"])
    )
      return false;
    const starts = q["starts"];
    const objectives = q["objectives"];
    if (!Array.isArray(starts) || !Array.isArray(objectives)) return false;
    for (let j = 0; j < starts.length; j++) if (!isQuestStart(starts[j])) return false;
    for (let j = 0; j < objectives.length; j++) if (!isQuestObjective(objectives[j])) return false;
    let qKeys = 7;
    if (hasKey(q, "level")) {
      qKeys++;
      if (!isPosInt(q["level"])) return false;
    }
    if (hasKey(q, "chainLevel")) {
      qKeys++;
      if (!isPosInt(q["chainLevel"])) return false;
    }
    if (hasKey(q, "descriptionStringIds")) {
      qKeys++;
      if (!isNonEmptyArrayOf(q["descriptionStringIds"], isStringId)) return false;
    }
    if (hasKey(q, "after")) {
      qKeys++;
      const after = q["after"];
      if (!Array.isArray(after) || after.length === 0) return false;
      for (let j = 0; j < after.length; j++) {
        const ref = after[j];
        if (
          !isObj(ref) ||
          !exactKeys(ref, 2) ||
          !isStr(ref["quest"]) ||
          !isStringId(ref["titleStringId"])
        )
          return false;
      }
    }
    if (hasKey(q, "part")) {
      qKeys++;
      if (!isPosInt(q["part"])) return false;
    }
    if (!exactKeys(q, qKeys)) return false;
  }
  return true;
}

const PIN_SYMBOL_ID = /^[A-Za-z][A-Za-z0-9_]*$/;
const ART_FILE = /^data\/(?:pins|ui)\/[A-Za-z][A-Za-z0-9_-]*\.[0-9a-f]{16}\.(?:svg|webp|png)$/;

function isPinPicture(value: unknown): boolean {
  if (
    !isObj(value) ||
    !exactKeys(value, 4) ||
    !isPosInt(value["width"]) ||
    !isPosInt(value["height"])
  )
    return false;
  const files = value["files"];
  if (
    !Array.isArray(files) ||
    files.length !== 3 ||
    !isStr(files[0]) ||
    !ART_FILE.test(files[0]) ||
    !isStr(files[1]) ||
    !ART_FILE.test(files[1]) ||
    !isStr(files[2]) ||
    !ART_FILE.test(files[2])
  )
    return false;
  const anchor = value["anchor"];
  return (
    Array.isArray(anchor) && anchor.length === 2 && isFiniteNum(anchor[0]) && isFiniteNum(anchor[1])
  );
}

function isPinSymbolsFile(value: unknown): boolean {
  if (
    !isObj(value) ||
    !exactKeys(value, 3) ||
    !isSourceRef(value["source"]) ||
    !isStr(value["spriteClass"])
  )
    return false;
  const symbols = value["symbols"];
  if (!Array.isArray(symbols)) return false;
  for (let i = 0; i < symbols.length; i++) {
    const sym = symbols[i];
    if (
      !isObj(sym) ||
      !exactKeys(sym, 4) ||
      !isStr(sym["id"]) ||
      !PIN_SYMBOL_ID.test(sym["id"]) ||
      !isPinPicture(sym["map"]) ||
      !isPinPicture(sym["legend"])
    )
      return false;
    const vb = sym["viewBox"];
    if (
      !Array.isArray(vb) ||
      vb.length !== 4 ||
      !isInt(vb[0]) ||
      !isInt(vb[1]) ||
      !isPosInt(vb[2]) ||
      !isPosInt(vb[3])
    )
      return false;
  }
  return true;
}

function isHerbsFile(value: unknown): boolean {
  if (!isObj(value) || !isStr(value["region"])) return false;
  const kinds = value["kinds"];
  const floors = value["floors"];
  const points = value["points"];
  const inside = value["inside"];
  if (
    !Array.isArray(kinds) ||
    !Array.isArray(floors) ||
    !isObj(points) ||
    !exactKeys(points, 3) ||
    !Array.isArray(inside)
  )
    return false;
  const x = points["x"];
  const y = points["y"];
  const z = points["z"];
  if (!Array.isArray(x) || !Array.isArray(y) || !Array.isArray(z)) return false;
  const rows = x.length;
  if (y.length !== rows || z.length !== rows) return false;
  let keys = 5;
  let tags: Array<unknown> | undefined;
  if (hasKey(value, "tags")) {
    keys++;
    if (!Array.isArray(value["tags"]) || value["tags"].length !== rows) return false;
    tags = value["tags"];
  }
  let alsoTags: Array<unknown> | undefined;
  if (hasKey(value, "alsoTags")) {
    keys++;
    if (!Array.isArray(value["alsoTags"])) return false;
    alsoTags = value["alsoTags"];
  }
  if (!exactKeys(value, keys)) return false;
  let kindSum = 0;
  for (let i = 0; i < kinds.length; i++) {
    const k = kinds[i];
    if (
      !isObj(k) ||
      !isStr(k["item"]) ||
      !isArrayOf(k["tables"], isStr) ||
      !isArrayOf(k["templates"], isStr) ||
      !isNat(k["count"])
    )
      return false;
    let kKeys = 4;
    if (hasKey(k, "nameStringId")) {
      kKeys++;
      if (!isStringId(k["nameStringId"])) return false;
    }
    if (!exactKeys(k, kKeys)) return false;
    kindSum += k["count"];
  }
  if (kindSum !== rows) return false;
  for (let i = 0; i < floors.length; i++) if (!isFloorRef(floors[i])) return false;
  for (let i = 0; i < rows; i++) {
    if (!isFiniteNum(x[i]) || !isFiniteNum(y[i]) || !isFiniteNum(z[i])) return false;
  }
  const floorCount = floors.length;
  for (let i = 0; i < inside.length; i++) {
    const pair = inside[i];
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      !isNat(pair[0]) ||
      pair[0] >= rows ||
      !isNat(pair[1]) ||
      pair[1] >= floorCount
    )
      return false;
  }
  if (tags !== undefined) {
    for (let i = 0; i < rows; i++) if (!isStr(tags[i])) return false;
  }
  if (alsoTags !== undefined) {
    for (let i = 0; i < alsoTags.length; i++) {
      const pair = alsoTags[i];
      if (
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        !isNat(pair[0]) ||
        pair[0] >= rows ||
        !isStr(pair[1])
      )
        return false;
    }
  }
  return true;
}

const validators = new Map<unknown, (value: unknown) => boolean>([
  [StringsFile, isStringsFile],
  [FeaturesFile, isFeaturesFile],
  [ContainersFile, isContainersFile],
  [MerchantsFile, isMerchantsFile],
  [InteriorIndex, isInteriorIndex],
  [QuestIndex, isQuestIndex],
  [PinSymbolsFile, isPinSymbolsFile],
  [HerbsFile, isHerbsFile],
]);

// Validates parsed JSON in place without Effect Schema object cloning; returns undefined to fall
// back to Schema.decodeEffect on invalid payloads or excess keys so errors and stripping match.
export function fastDecodeJson(schema: unknown, text: string): unknown {
  const validate = validators.get(schema);
  if (validate === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  return validate(parsed) ? parsed : undefined;
}
