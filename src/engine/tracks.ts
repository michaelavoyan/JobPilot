import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import type { Profile, Track } from "./config.ts";
import { DEFAULT_FIELD, fieldById, loadTracks } from "./config.ts";
import { chat, type ChatResult } from "./score/llm.ts";
import { extractJson } from "./score/json.ts";
import { configDir } from "./util.ts";

export interface DerivedTrack {
  key: string;
  label: string;
  weight: number;
  brief: string;
  title_include: string[];
  title_exclude: string[];
}

const SYSTEM = `You design job-search tracks for one candidate from their CV profile.
Return ONLY JSON:
{"tracks":[{"key":"lower_snake","label":"...","weight":1.0,"brief":"...","title_include":["..."],"title_exclude":["..."]}]}

Rules:
1. 2-4 tracks. Keys are unique lower_snake.
2. title_include: 5-15 short lowercase title phrases a matching posting would contain. Derive them from the candidate's current and previous titles, their seniority and realistic equivalents; include the market's other language where the profile shows it.
3. title_exclude: seniority traps (junior, intern) and roles from another function.
4. brief: 2-3 sentences stating the level, team size, domain and what does not qualify. It is the scorer's instruction.
5. weight 0.7-1.2. One track may be the main target; others are adjacent.
6. No company, product or brand names anywhere.`;

function text(value: unknown, cap: number): string {
  return typeof value === "string" ? value.trim().slice(0, cap) : "";
}

function terms(value: unknown, cap: number): string[] {
  if (!Array.isArray(value)) return [];
  const out = new Set<string>();
  for (const item of value) {
    const term = text(item, 80).toLowerCase();
    if (term) out.add(term);
    if (out.size >= cap) break;
  }
  return [...out];
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

/** Validate the model's tracks; throw rather than write something unusable. */
export function parseTracks(reply: string): DerivedTrack[] {
  const parsed = extractJson(reply) as { tracks?: unknown } | null;
  if (!parsed || !Array.isArray(parsed.tracks)) {
    throw new Error("the model returned no tracks");
  }

  const tracks: DerivedTrack[] = [];
  for (const raw of parsed.tracks.slice(0, 4)) {
    const rec = (raw ?? {}) as Record<string, unknown>;
    const label = text(rec.label, 60);
    const key = slug(text(rec.key, 40) || label);
    const include = terms(rec.title_include, 20);
    if (!key || !label || include.length < 2) continue;
    const weight = Number(rec.weight);
    tracks.push({
      key,
      label,
      weight: Number.isFinite(weight) ? Math.min(1.5, Math.max(0.5, weight)) : 1,
      brief: text(rec.brief, 600),
      title_include: include,
      title_exclude: terms(rec.title_exclude, 20),
    });
  }

  if (!tracks.length) throw new Error("the model returned no usable track");
  return tracks;
}

export async function deriveTracks(
  profile: Profile,
  chatFn: typeof chat = chat,
): Promise<DerivedTrack[]> {
  const field = fieldById(profile.field);
  const user = JSON.stringify({
    field: field?.label ?? DEFAULT_FIELD,
    fieldContext: field?.context ?? "",
    country: profile.country,
    currentTitle: profile.current_title ?? "",
    previousTitles: profile.previous_titles ?? [],
    totalYears: profile.experience.total_years,
    managementYears: profile.experience.management_years,
    maxTeamSize: profile.experience.max_team_size ?? null,
    peopleManagement: profile.people_management ?? [],
    domains: profile.domains ?? [],
    stack: profile.stack ?? [],
    interests: profile.interests ?? [],
    languages: profile.languages ?? {},
  });

  const reply: ChatResult = await chatFn(SYSTEM, user, 1600);
  return parseTracks(reply.text);
}

/** Replace the current field's tracks, keep the other fields as they are. */
export function writeTracks(profile: Profile, derived: DerivedTrack[]): void {
  const field = profile.field ?? DEFAULT_FIELD;
  let existing: Track[] = [];
  try {
    existing = loadTracks().filter((track) => (track.field ?? DEFAULT_FIELD) !== field);
  } catch {
    existing = [];
  }

  const tracks: Record<string, unknown> = {};
  const add = (track: Track) => {
    tracks[track.key] = {
      field: track.field ?? DEFAULT_FIELD,
      label: track.label,
      enabled: track.enabled,
      weight: track.weight,
      order: track.order,
      brief: track.brief,
      title_include: track.title_include,
      title_exclude: track.title_exclude,
    };
  };

  existing.forEach(add);
  derived.forEach((track, index) => {
    add({
      key: track.key,
      label: track.label,
      enabled: true,
      weight: track.weight,
      order: index + 1,
      brief: track.brief,
      title_include: track.title_include,
      title_exclude: track.title_exclude,
      field,
    });
  });

  writeFileSync(
    join(configDir(), "tracks.yaml"),
    stringify({ version: 1, generated: true, tracks }, { lineWidth: 0 }),
    "utf8",
  );
}

/** Derive and persist. Throws on a model failure; the caller keeps old tracks. */
export async function regenerateTracks(
  profile: Profile,
  chatFn: typeof chat = chat,
): Promise<DerivedTrack[]> {
  const tracks = await deriveTracks(profile, chatFn);
  writeTracks(profile, tracks);
  return tracks;
}
