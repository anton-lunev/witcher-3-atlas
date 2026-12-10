import { expect, test } from "vitest";
import { elementsUnder, parseXml } from "../../tools/extract/xml.ts";
import { corruptInput, text } from "./helpers.ts";

test("a document with a byte order mark, CRLF line ends, a declaration and comments reads its elements and attributes", () => {
  const root = parseXml(
    text(
      '﻿<?xml version="1.0" encoding="UTF-8"?>\r\n<!-- head -->\r\n<redxml>\r\n\t<loot name=\'a &amp; b\' chance="100">\r\n\t\t<!-- inner --><loot_entry name="x" />\r\n\t</loot>\r\n</redxml>\r\n<!-- tail -->\r\n',
    ),
    "f.xml",
  );
  expect(root.name).toBe("redxml");
  const [loot] = root.children;
  expect(loot?.name).toBe("loot");
  expect([...(loot?.attributes ?? [])]).toEqual([
    ["name", "a & b"],
    ["chance", "100"],
  ]);
  expect(loot?.children.map((child) => [child.name, child.attributes.get("name")])).toEqual([
    ["loot_entry", "x"],
  ]);
});

test("a name written twice in one element keeps its first value (C4)", () => {
  const root = parseXml(
    text('<loot player_level_min="0" player_level_max="100" player_level_max="0" />'),
    "f.xml",
  );
  expect(root.attributes.get("player_level_max")).toBe("100");
  expect(root.attributes.size).toBe(2);
});

test("text joins character data, CDATA and character references", () => {
  const root = parseXml(text("<tags>Quest, <![CDATA[a<b]]> &#65;&#x42;</tags>"), "f.xml");
  expect(root.text).toBe("Quest, a<b AB");
});

test("elementsUnder finds the named children of a parent of that name at any depth, without entering a match", () => {
  const root = parseXml(
    text(
      "<redxml><definitions><items><item name='a'><item name='inner' /></item><group><item name='nested' /></group></items></definitions><items><item name='b' /></items><item name='outside' /></redxml>",
    ),
    "f.xml",
  );
  expect(elementsUnder(root, "items", "item").map((item) => item.attributes.get("name"))).toEqual([
    "a",
    "b",
  ]);
});

test("a doctype, an unknown entity, a closing tag that does not match and trailing content are corrupt input", () => {
  expect(corruptInput(() => parseXml(text("<!DOCTYPE x><x />"), "d.xml")).file).toBe("d.xml");
  corruptInput(() => parseXml(text("<x a='&nbsp;' />"), "e.xml"));
  corruptInput(() => parseXml(text("<x><y></x></y>"), "m.xml"));
  corruptInput(() => parseXml(text("<x /><y />"), "t.xml"));
});
