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

  const missing = Object.keys(templateTracks).filter((key) => !(key in storedTracks));
  const upgrade = templateVersion > storedVersion;
  if (!missing.length && !upgrade) return null;

  if (upgrade) {
    // Additive: a shipped keyword that is absent is appended, so an install
    // from before a language was added starts matching it. Nothing the user
    // added is removed; a keyword they removed will return on an upgrade.
    for (const [key, track] of Object.entries(templateTracks)) {
      const target = storedTracks[key];
      if (!target) {
        storedTracks[key] = track;
        continue;
      }
      for (const field of ["title_include", "title_exclude"]) {
        const have = Array.isArray(target[field]) ? (target[field] as string[]) : [];
        for (const term of (track[field] as string[]) ?? []) {
          if (!have.includes(term)) have.push(term);
        }
        target[field] = have;
      }
    }
    return stringify(
      { ...storedDoc, version: templateVersion, tracks: storedTracks },
      { lineWidth: 0 },
    );
  }

  // Same version: append only the new tracks, keeping the file's formatting.
  const blocks = missing.map((key) => trackBlock(template, key)).filter(Boolean);
  if (!blocks.length) return null;

  const lines = stored.split(/\r?\n/);
  const start = lines.findIndex((line) => /^tracks:\s*$/.test(line));
  if (start < 0) return null;

  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].trim() !== "" && !/^\s/.test(lines[i])) {
      end = i;
      break;
    }
  }

  lines.splice(end, 0, "", ...blocks.join("\n\n").split("\n"));
  return lines.join("\n");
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
