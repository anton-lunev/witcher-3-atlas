// Files that run at the same time get their own Playwright context, but files that run one after
// another on a page share its storage. Each file starts empty, so a save never leaks forward.
localStorage.clear();
sessionStorage.clear();
await Promise.all(
  (await indexedDB.databases()).map(
    ({ name }) =>
      new Promise<void>((resolve, reject) => {
        if (name === undefined) return resolve();
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onblocked = () => reject(new Error(`open connection blocked deletion of ${name}`));
        request.onerror = () => reject(request.error ?? new Error(`could not delete ${name}`));
      }),
  ),
);
const root = await navigator.storage.getDirectory();
for await (const name of root.keys()) await root.removeEntry(name, { recursive: true });

export {};
