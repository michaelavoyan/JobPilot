import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { templatesDir } from "./util.ts";

/** Countries that ship a template. */
export function availableMarkets(): string[] {
  return readdirSync(templatesDir())
    .filter((file) => /^market\..+\.yaml$/.test(file))
    .map((file) => file.slice("market.".length, -".yaml".length))
    .sort();
}

/**
 * The raw YAML block of one track, from its key line to the next key or the end
 * of the file. Comments above the key are not part of it.
 */
function trackBlock(template: string, key: string): string {
  const lines = template.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `  ${key}:`);
  if (start < 0) return "";
  let end = start + 1;
  while (end < lines.length && !/^  [^\s#]/.test(lines[end])) end++;
  return lines.slice(start, end).join("\n").trimEnd();
}

/**
 * Adds tracks that ship in the template but are missing from an existing
 * tracks.yaml. Keys the user already has are never touched, and an install that
 * is up to date returns null — no rewrite, so comments and formatting survive.
 *
 * Fields are added over time; without this an existing browser would keep its
 * first tracks.yaml forever and never offer a new field.
 */
export function mergeTracksConfig(
  stored: string,
  template: string,
): string | null {
  const docOf = (text: string): Record<string, unknown> => {
    const parsed = parse(text) as Record<string, unknown> | null;
    return parsed ?? {};
  };

  const storedDoc = docOf(stored);
  const templateDoc = docOf(template);
  const storedTracks = (storedDoc.tracks ?? {}) as Record<string, Record<string, unknown>>;
  const templateTracks = (templateDoc.tracks ?? {}) as Record<string, Record<string, unknown>>;
  const storedVersion = Number(storedDoc.version ?? 1);
  const templateVersion = Number(templateDoc.version ?? 1);

  let changed = false;

  for (const [key, track] of Object.entries(templateTracks)) {
    const target = storedTracks[key];
    if (!target) {
      storedTracks[key] = track;
      changed = true;
      continue;
    }
    for (const field of ["title_include", "title_exclude"]) {
      const have = Array.isArray(target[field]) ? (target[field] as string[]) : [];
      const missing = ((track[field] as string[]) ?? []).filter((term) => !have.includes(term));
      if (missing.length) {
        target[field] = [...have, ...missing];
        changed = true;
      }
    }
  }

  // A version bump also refreshes the shipped guidance: brief, label, weight
  // and order. `enabled` stays as the user set it.
  if (templateVersion > storedVersion) {
    for (const [key, track] of Object.entries(templateTracks)) {
      const target = storedTracks[key];
      if (!target) continue;
      for (const field of ["brief", "label", "weight", "order"]) {
        if (track[field] !== undefined && target[field] !== track[field]) {
          target[field] = track[field];
          changed = true;
        }
      }
    }
  }

  if (!changed && storedVersion >= templateVersion) return null;

  return stringify(
    { ...storedDoc, version: Math.max(storedVersion, templateVersion), tracks: storedTracks },
    { lineWidth: 0 },
  );
}

export interface InitResult {
  created: string[];
  kept: string[];
  market: string;
}

/**
 * Seeds a config directory from the templates. Copies only what is missing, so
 * running it twice is safe, and it never creates a company file: the tenant
 * directory in the database owns that.
 */
export function initConfig(dir: string, market: string): InitResult {
  const markets = availableMarkets();
  if (!markets.includes(market)) {
    throw new Error(`unknown market "${market}". Available: ${markets.join(", ")}`);
  }

  const plan: [string, string][] = [
    ["profile.yaml", "profile.yaml"],
    ["tracks.yaml", "tracks.yaml"],
    [`market.${market}.yaml`, "market.yaml"],
  ];

  mkdirSync(dir, { recursive: true });
  const created: string[] = [];
  const kept: string[] = [];

  for (const [from, to] of plan) {
    const dest = join(dir, to);
    if (existsSync(dest)) {
      kept.push(to);
      continue;
    }
    copyFileSync(join(templatesDir(), from), dest);
    created.push(to);
  }

  return { created, kept, market };
}
