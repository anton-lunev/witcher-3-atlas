---
title: Build a RegExp Once
impact: LOW-MEDIUM
impactDescription: no recompilation per row
tags: javascript, regexp, optimization
---

## Build a RegExp Once

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

A constant pattern goes at module scope. A pattern built from user input (a search query) is built
once per query, in the parent, and passed down, not once per row.

**Incorrect (a new RegExp in every row):**

```tsx
function Highlight({ text, query }: { text: string; query: string }) {
  const pattern = new RegExp(`(${escapeRegExp(query)})`, "gi");
  return <HighlightParts parts={text.split(pattern)} />;
}
```

**Correct (built once for the list):**

```tsx
function ResultList({ results, query }: { results: ReadonlyArray<Result>; query: string }) {
  const pattern = new RegExp(`(${escapeRegExp(query.trim())})`, "gi");
  return (
    <ul>
      {results.map((result) => (
        <li key={result.id}>
          <HighlightParts parts={result.text.split(pattern)} />
        </li>
      ))}
    </ul>
  );
}
```

No `useMemo`: the React Compiler caches values in components (`rerender-no-manual-memo`). A
constant pattern needs no component at all: `const WHITESPACE = /\s+/;` at module scope.
`escapeRegExp` is your own helper: `RegExp.escape` is not in the ES2023 library the project
compiles against. Skip the pattern when the trimmed query is empty.

**Global patterns keep state.** A `/g` or `/y` pattern has a mutable `lastIndex`, so `test()` and
`exec()` on a shared instance give different answers on repeated calls:

```ts
const pattern = /foo/g;
pattern.test("foo"); // true, lastIndex is now 3
pattern.test("foo"); // false, lastIndex reset to 0
```

`split`, `replace` and `matchAll` do not depend on `lastIndex`, so sharing is safe for them.

Search matching itself belongs to the MiniSearch index (planned), with its own normalisation;
highlighting must normalise the same way, or highlights miss what search found. The component
names are illustrative.
