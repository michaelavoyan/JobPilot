import type { Job, Verdict } from "../types.ts";
import type { Market, Profile, Track } from "../config.ts";
import { commissionHeavy, toMonthly } from "../enrich/comp.ts";
import { inRadius } from "../enrich/location.ts";
import type { Field } from "../fields.ts";
import { fieldById } from "../fields.ts";
import { matchesAny, trackAcceptsTitle } from "./title.ts";

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Pure function. No clock, no network, no database — which is why it can be
 * exhaustively tested and why it can never flake.
 *
 * Order is deliberate: cheapest and most decisive rules first.
 */
export function hardFilter(
  job: Job,
  track: Track,
  profile: Profile,
  market: Market,
  fieldOverride?: Field,
): Verdict {
  const flags: string[] = [];
  const title = norm(job.title);
  const body = norm(job.description);

  // 1. Track-level title exclusions
  const excluded = matchesAny(title, track.title_exclude);
  if (excluded) return { ok: false, reason: `title_exclude:${excluded}`, flags };

  // 2. Title must belong to the track. Explicit interests widen the net: if
  //    the candidate typed "product manager", those postings must reach the
  //    scorer even though the track keywords would not match them.
  const interest = matchesAny(title, profile.interests ?? []);
  if (!interest && !trackAcceptsTitle(title, track)) {
    return { ok: false, reason: "title_not_in_track", flags };
  }

  // 3. Field exclusions. A track keyword can match a role that belongs to a
  //    different field entirely — "sales" inside "Sales Engineer" is the classic
  //    case — so the field is consulted before anything expensive runs.
  const field = fieldOverride ?? fieldById(profile.field);
  if (field) {
    const outsideField = matchesAny(title, field.excludeTitles);
    if (outsideField) return { ok: false, reason: `field_exclude:${outsideField}`, flags };
  }

  // 4. Market-wide seniority traps (intern / junior / student)
  for (const pattern of market.exclude_title_patterns) {
    try {
      if (new RegExp(pattern, "i").test(job.title)) {
        return { ok: false, reason: "seniority_trap", flags };
      }
    } catch {
      // A malformed pattern in config must not break the run.
    }
  }

  // 5. Security clearance / citizenship requirements
  if (profile.authorization_must_pass) {
    for (const pattern of market.clearance_patterns) {
      const re = new RegExp(pattern, "i");
      if (re.test(job.title) || re.test(job.description)) {
        return { ok: false, reason: "clearance_required", flags };
      }
    }
  }

  // 6. Location. `remote_ok` permits remote roles; it must never let an
  //    out-of-radius on-site role through — that is how a radius filter
  //    quietly stops filtering.
  if (job.remote) {
    if (!profile.locations.remote_ok) {
      return { ok: false, reason: "location", flags };
    }
    // "Remote" is meaningless without a scope. A role marked remote but tied
    // to another region is not remote for this candidate.
    const scope = norm(job.locations.join(" "));
    const worldwide = /\b(worldwide|anywhere|global|fully remote)\b/.test(scope);
    if (!worldwide) {
      const denied = (market.remote_deny_regions ?? []).find((region) =>
        scope.includes(norm(region)),
      );
      if (denied) return { ok: false, reason: `remote_region:${denied}`, flags };

      // "Remote" alone says nothing about where. Anything else — a city, a
      // country, a region — must be in this market, or the role is not remote
      // for this candidate.
      const remainder = scope
        .replace(/\b(remote|fully|work from home|wfh|distributed|hybrid)\b/g, "")
        .replace(/[^a-z\u0590-\u05FF]/g, "");
      if (remainder) {
        const home = [
          ...(market.country_names ?? []),
          ...Object.values(market.city_aliases ?? {}),
          ...profile.locations.allowed,
          ...profile.locations.regions,
        ]
          .filter((token) => token && token !== "Remote" && token !== "Hybrid")
          .map(norm);
        if (!home.some((token) => scope.includes(token))) {
          return { ok: false, reason: `remote_outside:${scope}`, flags };
        }
      }
    }
    flags.push("remote");
  } else if (job.locations.length === 0) {
    // Unknown location is not evidence of a bad location. Pass it with a flag
    // so the digest can show it, rather than dropping it silently.
    flags.push("location_unclear");
  } else if (!profile.locations.allowed.length && !profile.locations.regions.length) {
    // No radius configured yet — a new user who has only uploaded a CV. Absence
    // of a radius is not permission to search the world: the posting must still
    // be in the market's country.
    const haystack = norm(job.locations.join(" "));
    const tokens = [
      ...(market.country_names ?? []),
      ...Object.values(market.city_aliases ?? {}),
    ].filter((token) => token && token !== "Remote" && token !== "Hybrid");

    if (!tokens.some((token) => haystack.includes(norm(token)))) {
      return { ok: false, reason: "location_country", flags };
    }
    flags.push("location_unfiltered");
  } else {
    const { hit, matched } = inRadius(
      job.locations,
      profile.locations.allowed,
      profile.locations.regions,
    );
    if (hit) {
      if (matched) flags.push(`near:${matched}`);
    } else {
      return { ok: false, reason: "location", flags };
    }
  }

  // 7. Salary floor. Only enforced when both sides are known: a guessed
  //    floor silently deletes jobs, which is the worst failure mode here.
  // OTE and commission postings quote a total, not a base. Rejecting them on
  // the floor discards exactly the roles a sales candidate wants.
  const commission = commissionHeavy(
    `${job.title} ${job.description} ${job.comp?.raw ?? ""}`,
  );
  const floor = toMonthly(profile.comp_floor);
  const actual = toMonthly(job.comp);
  if (commission) flags.push("commission_heavy");
  if (!commission && floor !== undefined && actual !== undefined && actual < floor * 0.85) {
    return { ok: false, reason: "comp_below_floor", flags };
  }

  // Signals the scorer should see, not rejections.
  if (!job.description || job.description.length < 200) flags.push("insufficient_text");
  if (body.includes("hands-on") || job.title.toLowerCase().includes("hands-on")) flags.push("hands_on");

  return { ok: true, flags };
}
