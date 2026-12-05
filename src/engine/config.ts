import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import type { Comp } from "./types.ts";
import { configDir, warn } from "./util.ts";
import { DEFAULT_FIELD, FIELDS } from "./fields.ts";
import type { Field } from "./fields.ts";

export { FIELDS, DEFAULT_FIELD, fieldById } from "./fields.ts";
export type { Field } from "./fields.ts";

export interface Track {
  key: string;
  label: string;
  enabled: boolean;
  weight: number;
  order: number;
  brief: string;
  title_include: string[];
  title_exclude: string[];
  /** A level token set the plan may provide: manager, lead, head, director... */
  level_tokens?: string[];
  /** Domain tokens: mobile, platform, frontend, r&d... */
  domain_tokens?: string[];
  /** Function tokens: engineering, technology, software... They keep a
   *  level-only track from accepting a senior title in another function. */
  function_tokens?: string[];
  /** The field this track belongs to. Absent means "it", for older configs. */
  field?: string;
}

export interface ProfileLocations {
  allowed: string[];
  regions: string[];
  commute_max_minutes?: number;
  remote_ok: boolean;
  hybrid_ok: boolean;
  onsite_only_ok: boolean;
}

export interface Profile {
  name: string;
  email?: string;
  phone?: string;
  country: string;
  /** Filename of the CV this profile came from, shown in the UI. */
  cv_file?: string;
  /** The primary kind of work being searched for. */
  field?: string;
  /** Adjacent fields, searched with the primary one. */
  also_fields?: string[];
  experience: {
    total_years: number;
    management_years: number;
    max_team_size?: number;
    employment_status?: string;
  };
  headline?: string;
  current_title?: string;
  previous_titles?: string[];
  domains: string[];
  /** Fields the candidate wants to move into, beyond what the CV proves. */
  interests: string[];
  stack: string[];
  ai_practice: string[];
  people_management: string[];
  languages?: Record<string, string>;
  education?: { degree?: string; institution?: string };
  military?: { unit?: string; rank?: string };
  citizenship?: string[];
  comp_floor: Comp | null;
  locations: ProfileLocations;
  authorization_must_pass: boolean;
}

export interface Market {
  country: string;
  currency: string;
  comp_period: string;
  sources: Record<string, { enabled: boolean; note?: string }>;
  clearance_patterns: string[];
  exclude_title_patterns: string[];
  city_aliases: Record<string, string>;
  /** Currency code -> the strings that represent it in postings. */
  currency_markers: Record<string, string[]>;
  /** Country code for the Adzuna feed, when this market has one. */
  adzuna_country?: string;
  /** How this country is written in postings. */
  country_names: string[];
  /** Regions that mean "remote, but not for candidates in this market".
   *  A remote posting whose location names one of these is dropped. */
  remote_deny_regions: string[];
}

export interface Company {
  name: string;
  source: string;
  slug?: string;
  uid?: string;
  token?: string;
}

function readYaml<T>(name: string): T {
  const dir = configDir();
  const path = resolve(dir, name);
  if (!existsSync(path)) {
    throw new Error(
      `missing ${name} in ${dir}.\n` +
        "Nothing user-specific is stored in the repository. Create your config first:\n" +
        "  npm run init\n" +
        "then edit the files it creates, or point at an existing directory with --config <dir>.",
    );
  }
  const value = parse(readFileSync(path, "utf8")) as T;
  if (value === null || value === undefined) {
    throw new Error(`${path} is empty`);
  }
  return value;
}

/** What a profile file may contain: everything in Profile, with a partial
 *  locations block, because a hand-written file often omits fields. */
export type ProfileFile = Omit<Profile, "locations"> & {
  locations?: Partial<ProfileLocations>;
};

function normaliseLocations(raw: Partial<ProfileLocations> | undefined): ProfileLocations {
  return {
    allowed: Array.isArray(raw?.allowed) ? raw.allowed : [],
    regions: Array.isArray(raw?.regions) ? raw.regions : [],
    commute_max_minutes: raw?.commute_max_minutes,
    remote_ok: typeof raw?.remote_ok === "boolean" ? raw.remote_ok : true,
    hybrid_ok: typeof raw?.hybrid_ok === "boolean" ? raw.hybrid_ok : true,
    onsite_only_ok: typeof raw?.onsite_only_ok === "boolean" ? raw.onsite_only_ok : false,
  };
}

/**
 * config/profile.yaml is generated from your CV (`npm run profile`) or copied
 * from templates/. It is input, never a hardcoded default.
 */
export function loadProfile(): Profile {
  const file = readYaml<ProfileFile>("profile.yaml");
  const p: Profile = { ...file, locations: normaliseLocations(file.locations) };

  if (!p.name || p.name === "Your Name") {
    throw new Error(
      `${configDir()}/profile.yaml has no name. Run: npm run profile -- <cv.pdf> ` +
        "or edit the file by hand.",
    );
  }
  if (!p.experience) throw new Error(`${configDir()}/profile.yaml: experience block is required`);

  p.comp_floor = p.comp_floor ?? null;
  p.authorization_must_pass = p.authorization_must_pass ?? true;
  p.domains = p.domains ?? [];
  p.interests = p.interests ?? [];
  p.field = p.field ?? "it";
  p.also_fields = Array.isArray(p.also_fields) ? p.also_fields : [];
  p.stack = p.stack ?? [];
  p.ai_practice = p.ai_practice ?? [];
  p.people_management = p.people_management ?? [];

  if (!p.experience.total_years) {
    throw new Error(
      `${configDir()}/profile.yaml: experience.total_years must be greater than 0`,
    );
  }
  if (!p.stack.length) warn("profile: stack is empty — scoring quality will suffer");
  if (!p.domains.length) warn("profile: domains is empty — scoring quality will suffer");
  if (!p.locations.allowed.length && !p.locations.regions.length) {
    warn("profile: no commute radius set — on-site roles will not be filtered by location");
  }
  return p;
}

export function loadTracks(): Track[] {
  let raw: { tracks?: Record<string, Omit<Track, "key">> };
  try {
    raw = readYaml<{ tracks: Record<string, Omit<Track, "key">> }>("tracks.yaml");
  } catch {
    // The catalog is gone; a profile without a plan simply has no tracks yet.
    return [];
  }
  if (!raw.tracks) throw new Error("config/tracks.yaml: tracks block is required");
  return Object.entries(raw.tracks).map(([key, t]) => {
    const field = t.field ?? DEFAULT_FIELD;
    if (!FIELDS.some((entry) => entry.id === field)) {
      throw new Error(
        `config/tracks.yaml: track "${key}" names unknown field "${field}". ` +
          `Known fields: ${FIELDS.map((entry) => entry.id).join(", ")}`,
      );
    }
    return {
      key,
      label: t.label ?? key,
      enabled: t.enabled ?? true,
      weight: t.weight ?? 1,
      order: t.order ?? 99,
      brief: t.brief ?? "",
      title_include: t.title_include ?? [],
      title_exclude: t.title_exclude ?? [],
      level_tokens: t.level_tokens ?? [],
      domain_tokens: t.domain_tokens ?? [],
      function_tokens: t.function_tokens ?? [],
      field,
    };
  });
}

/** The tracks a profile's field searches. A typo in `field` is caught by loadTracks. */
export function tracksForField(tracks: Track[], field: string | undefined): Track[] {
  const id = field ?? DEFAULT_FIELD;
  return tracks.filter((track) => (track.field ?? DEFAULT_FIELD) === id);
}

/**
 * The write-path guard for a field selection. Returns the message to show, or
 * null. Adjacency is capped at two: a third field is not "adjacent", it is a
 * different search.
 */
export function invalidFieldSelection(field: string, also: string[]): string | null {
  const known = new Set(FIELDS.map((entry) => entry.id));
  if (!known.has(field)) return `unsupported field "${field}"`;
  if (also.length > 2) return "choose at most two adjacent fields";
  for (const id of also) {
    if (!known.has(id)) return `unsupported field "${id}"`;
    if (id === field) return "the primary field cannot also be adjacent";
  }
  if (new Set(also).size !== also.length) return "duplicate adjacent field";
  return null;
}

/** Primary field plus adjacent ones, known and de-duplicated. */
export function fieldsForProfile(profile: {
  field?: string;
  also_fields?: string[];
}): string[] {
  const known = new Set(FIELDS.map((field) => field.id));
  const primary =
    profile.field && known.has(profile.field) ? profile.field : DEFAULT_FIELD;
  const also = (profile.also_fields ?? []).filter(
    (id) => known.has(id) && id !== primary,
  );
  return [primary, ...new Set(also)];
}

/** The fields a directory can offer: those with at least one enabled track. */
export function fieldsWithTracks(tracks: Track[]): Field[] {
  const enabled = tracks.filter((track) => track.enabled);
  return FIELDS.filter((field) =>
    enabled.some((track) => (track.field ?? DEFAULT_FIELD) === field.id),
  );
}

/**
 * Enabled tracks for the field. Throws when a declared field has none: scoring
 * nothing silently is worse than failing the run with the reason.
 */
export function enabledTracksForField(
  tracks: Track[],
  field: string | undefined,
): Track[] {
  return enabledTracksForFields(tracks, [field ?? DEFAULT_FIELD]);
}

/**
 * Enabled tracks for a primary field and its adjacents. A field without tracks
 * contributes nothing; if that leaves no track at all the run fails with the
 * primary field named.
 */
export function enabledTracksForFields(
  tracks: Track[],
  fields: string[],
): Track[] {
  const selected = tracks.filter(
    (track) => track.enabled && fields.includes(track.field ?? DEFAULT_FIELD),
  );
  if (!selected.length) {
    throw new Error(
      `config/tracks.yaml: no enabled track for field "${fields[0] ?? DEFAULT_FIELD}"`,
    );
  }
  return selected;
}

export function loadMarket(): Market {
  const m = readYaml<Market>("market.yaml");
  if (!m.country) throw new Error("config/market.yaml: country is required");
  if (!m.currency) throw new Error("config/market.yaml: currency is required");
  if (!m.comp_period) throw new Error("config/market.yaml: comp_period is required");
  m.sources = m.sources ?? {};
  m.clearance_patterns = m.clearance_patterns ?? [];
  m.exclude_title_patterns = m.exclude_title_patterns ?? [];
  m.city_aliases = m.city_aliases ?? {};
  m.currency_markers = m.currency_markers ?? {};
  m.remote_deny_regions = m.remote_deny_regions ?? [];
  m.country_names = m.country_names ?? [];
  return m;
}

/** Optional: the tenant directory in the database is the primary source, and
 *  this file only holds manual pins. */

/** Changes whenever the profile or track briefs change, forcing a re-score. */
export function profileHash(profile: Profile, tracks: Track[]): string {
  const payload = JSON.stringify({
    experience: profile.experience,
    stack: profile.stack,
    domains: profile.domains,
    ai_practice: profile.ai_practice,
    people_management: profile.people_management,
    comp_floor: profile.comp_floor,
    locations: profile.locations,
    field: profile.field ?? DEFAULT_FIELD,
    also_fields: [...(profile.also_fields ?? [])].sort(),
    tracks: tracks.map((t) => ({
      key: t.key,
      brief: t.brief,
      weight: t.weight,
      // Filtering depends on these; leaving them out meant a keyword edit never
      // re-examined postings that had already been rejected or scored.
      title_include: t.title_include,
      title_exclude: t.title_exclude,
    })),
  });
  return createHash("sha1").update(payload).digest("hex").slice(0, 16);
}
