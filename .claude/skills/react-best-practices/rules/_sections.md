# Sections

The section id in parentheses is the filename prefix of its rules. Impact levels are for this
client-rendered app with no server; Vercel's ordering puts server waterfalls first.

`react-patterns.md` (the component, hook, Effect, ref and context basics) comes before every
section: read it first when writing a new component.

## 1. Component structure (structure)

**Impact:** HIGH (maintainability)
**Description:** One job per file, narrow APIs, derive instead of duplicating, compose JSX instead
of config maps.

## 2. Bundle size (bundle)

**Impact:** CRITICAL
**Description:** Leaf imports, analysable import paths, `lazy` for heavy views, preload on intent.

## 3. Re-renders (rerender)

**Impact:** HIGH
**Description:** No manual memoisation; derive during render; interaction in events; narrow
subscriptions; transitions for non-urgent updates.

## 4. Client data and events (client)

**Impact:** HIGH
**Description:** Data through atoms and the data service, never fetch in an Effect; stored
preferences through schema-checked atoms; shared listeners; page shortcuts in the registry, the
focused element owns its keys.

## 5. Waterfalls (async)

**Impact:** MEDIUM
**Description:** Start independent work together and await late, in plain `async` code and in
tools. Effect code states its concurrency.

## 6. Rendering (rendering)

**Impact:** MEDIUM
**Description:** Long lists, SVG, conditional JSX, `Activity`, pending states.

## 7. JavaScript performance (js)

**Impact:** LOW
**Description:** Micro-optimisations for measured hot paths only: the map's pointer and drag
handlers, long lists, the search index.

## 8. Advanced (advanced)

**Impact:** LOW
**Description:** Effect Events, latest-handler refs, one-time app setup.
