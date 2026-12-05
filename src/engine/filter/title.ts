import type { Market, Track } from "../config.ts";
import { DEFAULT_FIELD, fieldById } from "../fields.ts";
import type { Field } from "../fields.ts";

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** The first needle contained in the text, or undefined. Substring by design. */
export function matchesAny(haystack: string, needles: string[]): string | undefined {
  for (const needle of needles) {
    if (!needle) continue;
    if (haystack.includes(norm(needle))) return needle;
  }
  return undefined;
}

/**
 * Whether a title belongs to the field, using the same rules as the hard
 * filter: a track must include it, its own exclusions must not, and neither the
 * field exclusions nor the market's seniority traps may match.
 *
 * Discovery uses this so a board is accepted for the roles it has, not for its
 * total headcount.
 */
/** A track accepts a title by exact phrase or by level + domain tokens. */
export function trackAcceptsTitle(title: string, track: Track): boolean {
  const text = norm(title);
  if (!text) return false;
  if (matchesAny(text, track.title_exclude)) return false;
  if (matchesAny(text, track.title_include)) return true;

  const levels = track.level_tokens ?? [];
  const domains = track.domain_tokens ?? [];
  const functions = track.function_tokens ?? [];
  if (!levels.length) return false;
  if (!matchesAny(text, levels)) return false;

  // A level word alone would accept "VP HR" and "Director of Marketing". The
  // function and domain words come from the plan, never from a shipped list.
  const gates = [...functions, ...domains];
  if (!gates.length) return true;
  return Boolean(matchesAny(text, gates));
}

export function titleInField(
  title: string,
  field: Field | undefined,
  tracks: Track[],
  market?: Market,
): boolean {
  const text = norm(title);
  if (!text) return false;

  const inATrack = tracks.some((track) => trackAcceptsTitle(text, track));
  if (!inATrack) return false;

  if (field && matchesAny(text, field.excludeTitles)) return false;

  for (const pattern of market?.exclude_title_patterns ?? []) {
    try {
      if (new RegExp(pattern, "i").test(title)) return false;
    } catch {
      // A malformed pattern must not break discovery.
    }
  }
  return true;
}

/** A predicate for discovery, or undefined when there is no field to read. */
export function fieldTitleMatcher(
  field: Field | undefined,
  tracks: Track[],
  market?: Market,
): (title: string) => boolean {
  return (title) => titleInField(title, field, tracks, market);
}

/**
 * The predicate for a primary field and its adjacents: a title counts when it
 * belongs to any of their tracks, with that field's own exclusions applied.
 */
export function fieldsTitleMatcher(
  fields: string[],
  tracks: Track[],
  market?: Market,
): (title: string) => boolean {
  const selected = fields
    .map((id) => fieldById(id))
    .filter((field): field is Field => Boolean(field));
  return (title) =>
    selected.some((field) =>
      titleInField(
        title,
        field,
        tracks.filter((track) => (track.field ?? DEFAULT_FIELD) === field.id),
        market,
      ),
    );
}
