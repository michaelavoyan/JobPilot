import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { getMeta, setMeta, type Db } from "./db.ts";

const NAME = /^jobs-\d{8}-\d{9}\.db$/;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * A consistent single-file copy of the database.
 *
 * `VACUUM INTO` is used rather than copying the file: the database runs in WAL
 * mode, so a plain copy can miss the last transactions. This one cannot.
 */
export function backupDatabase(db: Db, dir: string, keep = 1): string {
  const target = resolve(dir);
  mkdirSync(target, { recursive: true });

  // 20261124-215412387: sortable, and the retention pattern depends on it.
  const stamp = new Date().toISOString().replace(/[-:.Z]/g, "").replace("T", "-");
  const file = join(target, `jobs-${stamp}.db`);
  // Path is generated here; the quote escaping is belt and braces.
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);

  const files = readdirSync(target)
    .filter((name) => NAME.test(name))
    .sort();
  while (files.length > keep) {
    const oldest = files.shift();
    if (oldest) rmSync(join(target, oldest), { force: true });
  }
  return file;
}

export function listBackups(dir: string): string[] {
  try {
    return readdirSync(resolve(dir))
      .filter((name) => NAME.test(name))
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

/**
 * The irreplaceable data: what the candidate decided and the rules they
 * confirmed. Jobs are refetched, scores recomputed and boards rediscovered, so
 * a change here — not in the run — is what makes a snapshot worth keeping.
 */
export function decisionSignature(db: Db): string {
  const decisions = db
    .prepare("SELECT COUNT(*) AS n, COALESCE(MAX(updated_at), '') AS t FROM decisions")
    .get() as { n: number; t: string };
  const constraints = db
    .prepare("SELECT id, status FROM learning_constraints ORDER BY id")
    .all() as { id: string; status: string }[];
  return createHash("sha1")
    .update(JSON.stringify({ decisions, constraints }))
    .digest("hex")
    .slice(0, 16);
}

export type BackupReason = "changed" | "weekly" | "manual";

export interface BackupResult {
  path: string | null;
  reason: BackupReason | null;
}

function write(db: Db, dir: string, now: number): string {
  const path = backupDatabase(db, dir, 1);
  setMeta(db, "backup.at", new Date(now).toISOString());
  setMeta(db, "backup.data", decisionSignature(db));
  return path;
}

/** An explicit request always writes one snapshot. */
export function backupNow(db: Db, dir: string, now = Date.now()): string {
  return write(db, dir, now);
}

/**
 * Snapshot only when the irreplaceable data changed, with a weekly floor so a
 * quiet installation still has a recent copy. The newest snapshot is the only
 * one kept: older full copies were mostly refetchable jobs.
 */
export function backupIfNeeded(db: Db, dir: string, now = Date.now()): BackupResult {
  const signature = decisionSignature(db);
  const previous = getMeta(db, "backup.data");
  const lastAt = getMeta(db, "backup.at");
  const last = lastAt ? Date.parse(lastAt) : Number.NaN;

  const changed = signature !== previous;
  const weekly =
    listBackups(dir).length === 0 || !Number.isFinite(last) || now - last >= WEEK_MS;
  if (!changed && !weekly) return { path: null, reason: null };

  return { path: write(db, dir, now), reason: changed ? "changed" : "weekly" };
}
