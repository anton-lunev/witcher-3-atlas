import {
  type FixtureChunk,
  type FixtureProperty,
  prop,
  templateImport,
  writeResource,
} from "./write-resource.ts";

export interface JournalEntry {
  readonly className: string;
  readonly properties: ReadonlyArray<FixtureProperty>;
  readonly children?: ReadonlyArray<JournalEntry>;
  // A `CJournalPath` chain stored after the children, outermost GUID first (`huntingQuestPath`).
  readonly path?: { readonly field: string; readonly guids: ReadonlyArray<string> };
}

export function writeJournal(
  entryType: "ptr:CJournalBase" | "handle:CJournalBase",
  root: JournalEntry,
  templates: ReadonlyArray<string> = [],
): Uint8Array {
  const chunks: Array<FixtureChunk> = [
    {
      className: "CJournalResource",
      properties: [prop("entry", entryType, { chunk: 1 })],
    },
  ];

  function add(
    { className, properties, children = [], path }: JournalEntry,
    parent: number,
  ): number {
    const index = chunks.length;
    const fields = [...properties];
    chunks.push({ className, parent, properties: fields });
    const pointers = children.map((child) => ({ chunk: add(child, index) }));
    if (path !== undefined) {
      const first = chunks.length;
      fields.push(prop(path.field, "handle:CJournalPath", { chunk: first }));
      path.guids.forEach((value, at, guids) => {
        const links = [prop("guid", "CGUID", value)];
        if (at + 1 < guids.length) {
          links.push(prop("child", "handle:CJournalPath", { chunk: first + at + 1 }));
        }
        chunks.push({
          className: "CJournalPath",
          parent: at === 0 ? index : first + at - 1,
          properties: links,
        });
      });
    }
    if (pointers.length > 0) {
      fields.push(prop("children", "array:2,0,ptr:CJournalContainerEntry", pointers));
    }
    return index;
  }

  add(root, 0);
  return writeResource({
    chunks,
    imports: templates.map(templateImport),
  });
}
