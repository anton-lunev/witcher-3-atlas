import type { Game } from "./game.ts";
import { utf8Text } from "./bytes.ts";
import { CorruptInput } from "./errors.ts";

/** One element of an XML document: its attributes in document order and its child elements. */
export interface XmlElement {
  readonly name: string;
  /** Each attribute once: a name written twice in one element keeps its first value. */
  readonly attributes: ReadonlyMap<string, string>;
  readonly children: ReadonlyArray<XmlElement>;
  /** The element's own text, its character data between and around its children, joined. */
  readonly text: string;
}

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);

const NAME = /[A-Za-z_:][-A-Za-z0-9_:.]*/y;
const SPACE = /[ \t\r\n]*/y;

/**
 * The root element of the UTF-8 XML document `bytes`, the subset of `docs/data-sources.md`,
 * section Loot definitions, part The XML files: an optional byte order mark and declaration,
 * comments, elements with single- or double-quoted attributes, character data with the five
 * named and the numeric character references, and CDATA sections. A name written twice in one
 * element keeps its first value. A document type declaration, an unknown entity, a closing tag
 * that does not match, or anything after the root element but comments and white space is
 * corrupt input naming `file` and the character offset.
 */
export function parseXml(bytes: Uint8Array, file: string): XmlElement {
  // TextDecoder drops a leading byte order mark.
  const text = utf8Text(bytes, file);
  let at = 0;
  const fail = (reason: string, offset = at): never => {
    throw new CorruptInput({ file, offset, reason });
  };
  const skipSpace = (): void => {
    SPACE.lastIndex = at;
    SPACE.exec(text);
    at = SPACE.lastIndex;
  };
  const name = (): string => {
    NAME.lastIndex = at;
    const match = NAME.exec(text);
    if (match === null) return fail("a name is expected");
    at = NAME.lastIndex;
    return match[0];
  };
  const until = (end: string, what: string): string => {
    const stop = text.indexOf(end, at);
    if (stop === -1) return fail(`${what} is not closed`);
    const body = text.slice(at, stop);
    at = stop + end.length;
    return body;
  };
  const decode = (raw: string, offset: number): string =>
    raw.replaceAll(/&([^;&]*);?/g, (whole, ref: string, index: number) => {
      const where = offset + index;
      if (!whole.endsWith(";")) return fail("a character reference has no ';'", where);
      const named = ENTITIES.get(ref);
      if (named !== undefined) return named;
      const code = /^#x[0-9A-Fa-f]+$/.test(ref)
        ? Number.parseInt(ref.slice(2), 16)
        : /^#[0-9]+$/.test(ref)
          ? Number.parseInt(ref.slice(1), 10)
          : undefined;
      if (code === undefined || code > 0x10ffff) {
        return fail(`unknown entity &${ref};`, where);
      }
      return String.fromCodePoint(code);
    });
  // Comments, processing instructions and white space between elements.
  const skipMisc = (): void => {
    for (;;) {
      skipSpace();
      if (text.startsWith("<!--", at)) {
        at += 4;
        until("-->", "a comment");
      } else if (text.startsWith("<?", at)) {
        at += 2;
        until("?>", "a declaration");
      } else if (text.startsWith("<!", at)) {
        fail("a document type declaration is not supported");
      } else {
        return;
      }
    }
  };

  const element = (): XmlElement => {
    if (text[at] !== "<") fail("an element is expected");
    at++;
    const tag = name();
    const attributes = new Map<string, string>();
    for (;;) {
      const before = at;
      skipSpace();
      if (text.startsWith("/>", at)) {
        at += 2;
        return { name: tag, attributes, children: [], text: "" };
      }
      if (text[at] === ">") {
        at++;
        break;
      }
      if (at === before) fail(`element ${tag}: white space is expected before an attribute`);
      const key = name();
      skipSpace();
      if (text[at] !== "=") fail(`attribute ${key} has no '='`);
      at++;
      skipSpace();
      const quote = text[at];
      if (quote !== '"' && quote !== "'") fail(`attribute ${key} is not quoted`);
      at++;
      const start = at;
      const raw = until(quote ?? '"', `attribute ${key}`);
      if (raw.includes("<")) fail(`attribute ${key} holds '<'`, start);
      if (!attributes.has(key)) attributes.set(key, decode(raw, start));
    }
    const children: Array<XmlElement> = [];
    const parts: Array<string> = [];
    for (;;) {
      const next = text.indexOf("<", at);
      if (next === -1) fail(`element ${tag} is not closed`);
      if (next > at) parts.push(decode(text.slice(at, next), at));
      at = next;
      if (text.startsWith("</", at)) {
        at += 2;
        const closing = name();
        if (closing !== tag) fail(`closing tag ${closing} does not match ${tag}`);
        skipSpace();
        if (text[at] !== ">") fail(`closing tag ${closing} is not closed`);
        at++;
        return { name: tag, attributes, children, text: parts.join("") };
      }
      if (text.startsWith("<!--", at)) {
        at += 4;
        until("-->", "a comment");
      } else if (text.startsWith("<![CDATA[", at)) {
        at += 9;
        parts.push(until("]]>", "a CDATA section"));
      } else if (text.startsWith("<?", at)) {
        at += 2;
        until("?>", "a processing instruction");
      } else if (text.startsWith("<!", at)) {
        fail("a document type declaration is not supported");
      } else {
        children.push(element());
      }
    }
  };

  skipMisc();
  const root = element();
  skipMisc();
  if (at < text.length) fail("only comments and white space may follow the root element");
  return root;
}

/** Each element below `root`, at any depth, named `name` whose parent is named `parent`, in document order. */
export function elementsUnder(
  root: XmlElement,
  parent: string,
  name: string,
): ReadonlyArray<XmlElement> {
  const found: Array<XmlElement> = [];
  const visit = (element: XmlElement): void => {
    for (const child of element.children) {
      if (child.name === name && element.name === parent) {
        found.push(child);
      } else {
        visit(child);
      }
    }
  };
  visit(root);
  return found;
}

export function readXml(game: Game, path: string): XmlElement {
  return parseXml(game.read(path), path);
}
