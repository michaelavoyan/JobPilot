/**
 * The engine expects synchronous files. The page has no filesystem, so the
 * worker keeps a small virtual one in memory and mirrors it to IndexedDB.
 * The SQLite database is not here: it lives in OPFS through its own VFS.
 */
type Entry = string | Uint8Array;

const files = new Map<string, Entry>();
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function normalise(path: string): string {
  const clean = path.replace(/\/+/g, "/").replace(/\/$/, "");
  return clean === "" ? "/" : clean;
}

function bytes(entry: Entry): Uint8Array {
  return typeof entry === "string" ? encoder.encode(entry) : entry;
}

function text(entry: Entry): string {
  return typeof entry === "string" ? entry : decoder.decode(entry);
}

function directoryEntries(dir: string): string[] {
  const prefix = dir === "/" ? "/" : `${dir}/`;
  const names = new Set<string>();
  for (const key of files.keys()) {
    if (!key.startsWith(prefix)) continue;
    const rest = key.slice(prefix.length);
    const first = rest.split("/")[0];
    if (first) names.add(first);
  }
  return [...names].sort();
}

let database: IDBDatabase | null = null;
let opening: Promise<IDBDatabase> | null = null;

function idb(): Promise<IDBDatabase> {
  if (database) return Promise.resolve(database);
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open("jobpilot-fs", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("files");
    };
    request.onsuccess = () => {
      database = request.result;
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
  return opening;
}

/**
 * Drop the connection and the in-memory copy. Used by a full reset: the files
 * are about to be deleted, and an open handle would block it.
 */
export function closeFs(): void {
  database?.close();
  database = null;
  opening = null;
  files.clear();
}

/** Load the mirrored files before the engine reads config or templates. */
export async function hydrateFs(): Promise<void> {
  const db = await idb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("files", "readonly");
    const store = tx.objectStore("files");
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      files.set(String(cursor.key), cursor.value as Entry);
      cursor.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function persist(path: string): void {
  void idb().then((db) => {
    const tx = db.transaction("files", "readwrite");
    const store = tx.objectStore("files");
    const entry = files.get(path);
    if (entry === undefined) store.delete(path);
    else store.put(entry, path);
  });
}

export function existsSync(path: string): boolean {
  const key = normalise(path);
  if (files.has(key)) return true;
  return [...files.keys()].some((name) => name.startsWith(`${key}/`));
}

export function mkdirSync(_path: string, _options?: { recursive?: boolean }): void {
  // Directories are implicit in the key space.
}

export function readdirSync(path: string): string[] {
  return directoryEntries(normalise(path));
}

export function readFileSync(path: string, encoding?: string | { encoding?: string }): string | Uint8Array {
  const entry = files.get(normalise(path));
  if (entry === undefined) {
    const error = new Error(`ENOENT: no such file or directory, open '${path}'`);
    (error as NodeJS.ErrnoException).code = "ENOENT";
    throw error;
  }
  const wanted = typeof encoding === "string" ? encoding : encoding?.encoding;
  return wanted ? text(entry) : bytes(entry);
}

export function writeFileSync(
  path: string,
  data: string | Uint8Array,
  _encoding?: string,
): void {
  const key = normalise(path);
  files.set(key, typeof data === "string" ? data : data.slice());
  persist(key);
}

export function copyFileSync(source: string, target: string): void {
  const entry = files.get(normalise(source));
  if (entry === undefined) throw new Error(`ENOENT: no such file: '${source}'`);
  const key = normalise(target);
  files.set(key, typeof entry === "string" ? entry : entry.slice());
  persist(key);
}

export function rmSync(path: string, options?: { force?: boolean; recursive?: boolean }): void {
  const key = normalise(path);
  let removed = false;
  for (const name of [...files.keys()]) {
    if (name === key || name.startsWith(`${key}/`)) {
      files.delete(name);
      persist(name);
      removed = true;
    }
  }
  if (!removed && !options?.force) {
    throw new Error(`ENOENT: no such file or directory, rm '${path}'`);
  }
}

export function statSync(path: string): { isDirectory: () => boolean; mtimeMs: number } {
  const key = normalise(path);
  const directory = !files.has(key) && [...files.keys()].some((name) => name.startsWith(`${key}/`));
  if (!directory && !files.has(key)) throw new Error(`ENOENT: '${path}'`);
  return { isDirectory: () => directory, mtimeMs: Date.now() };
}
