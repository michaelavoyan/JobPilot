import type { Profile, Track } from "../config.ts";
import type { Job } from "../types.ts";
import { formatComp } from "../enrich/comp.ts";
import { excerpt } from "../enrich/normalize.ts";
import type { Field } from "../fields.ts";
import { fieldById } from "../fields.ts";
import { renderLearning } from "../learn.ts";
import type { LearningProfile } from "../learn.ts";

export const RUBRIC = `
Score each posting 0-100 against the candidate profile, per track.

90-100  Meets nearly every requirement; the profile is an obvious fit.
75-89   Strong fit; one gap you could argue past.
60-74   Plausible; meaningful gaps in scope, domain, or stack.
40-59   The title matches but the substance does not.
0-39    Wrong level, wrong domain, or unactionable.

Rules, in priority order:
1. Judge LEVEL first. A perfect toolset at the wrong seniority is a 40, not an 85.
2. A posting that says the role has no direct reports scores at most 50 on a management track.
3. A posting that states fewer than 3 reports scores at most 60 on a management track.
   States, not implies: when the posting is silent on the team, do not assume a small one.
   Judge the scope from the title, the level and the company, and add the flag "reports
   unstated". Silence is not evidence against a role.
4. Hebrew postings are judged on the same rubric. Never lower a score for language.
5. If the posting itself has no description or fewer than 200 characters (the filter flags
   it "insufficient_text"), cap the score at 55. An excerpt ending in an ellipsis was
   shortened by this tool, not by the posting: judge the visible evidence and do not cap
   for that.
6. The candidate is based in COUNTRY_PLACEHOLDER. Treat work-authorisation requirements
   as a scoring signal: a role that demands authorisation the candidate may not hold
   scores low even when the skills fit.
7. Do not reward keyword overlap alone. Domain and scope matter more than tool names.
8. Weight level at 50%, leadership scope at 25% and domain at 25%. A domain that is
   adjacent to the candidate's costs at most 10 points; do not score it as another field.
9. The candidate's own decisions are the scale. When the block below lists role they
   applied to and roles they skipped, with the scores those roles received, treat the
   applied ones as the bar: a posting at least as good as an application belongs in that
   band, and one they would plausibly skip stays below it. With no decisions listed, use
   the profile and the tracks.
10. A step down, or a domain that transfers only partly, is a cost priced into the score
    and named in the reasons. It is not a disqualification.
`.trim();

const CONTRACT = `
Return ONLY JSON, no prose and no markdown fences:

{
  "results": [
    {
      "i": <job index from the input>,
      "scores": {
        "<track_key>": {
          "score": <integer 0-100>,
          "reasons": ["<max 3 short phrases, <= 90 chars each>"],
          "flags": ["<optional short machine-readable flags>"]
        }
      }
    }
  ]
}

Include an entry for every job index and every track key requested for it.
`.trim();

export function buildProfileBlock(p: Profile, fieldOverride?: Field): string {
  const lines: string[] = [];
  const field = fieldOverride ?? fieldById(p.field);
  if (field) lines.push(`Target field: ${field.label} — ${field.context}`);
  lines.push(`Name: ${p.name}`);
  if (p.headline) lines.push(`Headline: ${p.headline}`);
  lines.push(
    `Experience: ${p.experience.total_years} years total, ${p.experience.management_years} in management` +
      (p.experience.max_team_size ? `, largest team ${p.experience.max_team_size}` : ""),
  );
  if (p.current_title) lines.push(`Current title: ${p.current_title}`);
  if (p.previous_titles?.length) lines.push(`Previous titles: ${p.previous_titles.join(", ")}`);
  if (p.domains.length) lines.push(`Domains: ${p.domains.join(", ")}`);
  if (p.interests?.length) lines.push(`Also open to: ${p.interests.join(", ")}`);
  if (p.stack.length) lines.push(`Tools and stack: ${p.stack.join(", ")}`);
  if (p.ai_practice.length) lines.push(`AI practice: ${p.ai_practice.join(", ")}`);
  if (p.people_management.length) lines.push(`Management experience: ${p.people_management.join(", ")}`);
  if (p.languages) {
    lines.push(
      `Languages: ${Object.entries(p.languages)
        .map(([k, v]) => `${k} ${v}`)
        .join(", ")}`,
    );
  }
  if (p.education?.degree) lines.push(`Education: ${p.education.degree}`);
  if (p.locations.allowed.length) {
    lines.push(`Commute radius: ${p.locations.allowed.join(", ")}`);
  }
  lines.push(`Remote acceptable: ${p.locations.remote_ok ? "yes" : "no"}`);
  return lines.join("\n");
}

export function buildSystem(country: string, field?: string): string {
  const rules = RUBRIC.replace("COUNTRY_PLACEHOLDER", country || "an unspecified country");
  return [
    field
      ? `You are a strict recruiter for ${field} roles, scoring job postings for one specific candidate.`
      : "You are a strict recruiter scoring job postings for one specific candidate.",
    "You are calibrated: you do not inflate scores to be encouraging, and you do not",
    "penalise a posting for being written in a language other than the candidate's first.",
    "",
    rules,
    "",
    CONTRACT,
  ].join("\n");
}

export function buildUser(
  profile: Profile,
  tracks: Track[],
  items: { job: Job; tracks: string[] }[],
  learning?: LearningProfile,
  field?: Field,
): string {
  const parts: string[] = [];

  parts.push("# CANDIDATE PROFILE\n" + buildProfileBlock(profile, field));

  const batchTracks = [...new Set(items.flatMap((i) => i.tracks))];
  const learned = renderLearning(learning, batchTracks);
  if (learned) parts.push("# WHAT THIS CANDIDATE HAS DECIDED\n" + learned);

  parts.push(
    "# TRACKS\n" +
      tracks
        .map((t) => `## ${t.key} — ${t.label}\n${t.brief.trim()}`)
        .join("\n\n"),
  );

  parts.push(
    "# JOBS\n" +
      items
        .map((item, i) => {
          const j = item.job;
          const meta: string[] = [];
          if (j.locations.length) meta.push(j.locations.join(", "));
          if (j.remote) meta.push("remote");
          meta.push(`lang=${j.lang}`);
          const comp = formatComp(j.comp);
          if (comp) meta.push(comp);
          return [
            `[${i}] ${j.company} — ${j.title}`,
            `    ${meta.join(" | ")}`,
            `    tracks: ${item.tracks.join(", ")}`,
            `    ${excerpt(j.description, 1200)}`,
          ].join("\n");
        })
        .join("\n\n"),
  );

  parts.push(
    "# TASK\nScore every job above for each track key listed under that job. Return JSON only.",
  );

  return parts.join("\n\n");
}
