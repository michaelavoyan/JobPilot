import { closeFs } from "./shims/fs.ts";

/**
 * Everything the page owns: the config and database in OPFS, the mirror in
 * IndexedDB, the onboarding flags, and any cached response. Keys live in the
 * settings file, so they go with it.
 */
export async function clearLocalData(): Promise<void> {
  closeFs();

  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("config", { recursive: true });
  } catch {
    // Nothing stored, or storage is unavailable: there is nothing to remove.
  }

  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase("jobpilot-fs");
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });

  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("jobpilot")) localStorage.removeItem(key);
    }
  } catch {
    // Private mode may forbid storage; the reset still reloads.
  }

  if (typeof caches !== "undefined") {
    const names = await caches.keys();
    await Promise.all(names.map((name) => caches.delete(name)));
  }
}
