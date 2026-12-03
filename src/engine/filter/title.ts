import type { Market, Track } from "../config.ts";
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
export function titleInField(
  title: string,
  field: Field | undefined,
  tracks: Track[],
  market?: Market,
): boolean {
  const text = norm(title);
  if (!text) return false;

  const inATrack = tracks.some(
    (track) =>
      !matchesAny(text, track.title_exclude) && Boolean(matchesAny(text, track.title_include)),
  );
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
