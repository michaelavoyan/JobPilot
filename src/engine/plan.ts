import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import type { Market, Profile, Track } from "./config.ts";
import { loadTracks } from "./config.ts";
import { chat, type ChatResult } from "./score/llm.ts";
import { extractJson } from "./score/json.ts";
import { configDir, warn } from "./util.ts";

export interface PlanField {
  id: string;
  label: string;
  context: string;
  excludeTitles: string[];
}

export interface RunPlan {
  version: 1;
  createdAt: string;
  field: PlanField;
  tracks: Track[];
  filters: {
    /**
     * Free-form policy the model wants applied after the deterministic gates:
     * a note only, until the filter layer can execute it.
     */
    locationPolicy: string;
    seniorityPolicy: string;
    payPolicy: string;
  };
  sources: string[];
  discovery: { queries: string[] };
}

export interface Capabilities {
  sources: string[];
  countries: string[];
}

const SYSTEM = `You plan one job-search run for one candidate.
Return ONLY JSON:
{
 "field": {"id":"lower_snake","label":"...","context":"...","excludeTitles":["..."]},
 "tracks": [{"key":"lower_snake","label":"...","weight":1,"brief":"...","title_include":["..."],"title_exclude":["..."],"level_tokens":["..."],"domain_tokens":["..."],"function_tokens":["..."]}],
 "filters": {"locationPolicy":"...","seniorityPolicy":"...","payPolicy":"..."},
 "sources": ["<copy the provided list>"],
 "discovery": {"queries":["..."]}
}

Rules:
1. 1-4 tracks. Titles come from the candidate's CV; include realistic equivalents and the market's other language.
2. field.excludeTitles: roles from other functions, short lowercase phrases. Never a bare word like manager. Cover the non-engineering functions that actually appear in this market - corporate IT and MIS, internal support and help desk, and security administration that is not security engineering - in the market's languages. Decide the terms from the CV and the field; no fixed list.
3. Every track must include the generic leadership titles for its level, not only the
   candidate's exact current title: engineering manager, team lead, head of
   engineering, director of engineering, r&d manager, and equivalents in the
   market's other language. Domain-specific titles are additions, not replacements.
4. title_include holds 8-12 phrases. Keep every brief to at most two sentences.
   title_exclude is for seniority traps and functions outside the field only. Never put IC
   engineering words there (engineer, developer, qa): the level tokens already reject IC titles,
   and a phrase like 'software engineer' also matches 'software engineering manager'.
5. level_tokens: the words that mean this level in a title (manager, lead, head, director, vp) in the market's languages.
6. domain_tokens: the domain words (mobile, frontend, platform, data, r&d) in the market's languages.
7. function_tokens: the words that prove a title belongs to this function at all (engineering, technology, software, development, r&d) in the market's languages. At least one track must have function_tokens and an empty domain_tokens list, so generic engineering leadership survives without admitting a senior title from another function such as finance, marketing or HR.
8. filters describe the policy in one sentence each; they do not execute anything yet.
9. sources: copy the provided list unchanged; do not choose a subset.
10. discovery.queries: at most 8 web queries that would surface employers' ATS pages.
11. No company, product or brand names anywhere.`;

function text(value: unknown, cap: number): string {
  return typeof value === "string" ? value.trim().slice(0, cap) : "";
}

function list(value: unknown, cap: number, maxItems: number): string[] {
  if (!Array.isArray(value)) return [];
  const out = new Set<string>();
  for (const item of value) {
    const term = text(item, cap).toLowerCase();
    if (term) out.add(term);
    if (out.size >= maxItems) break;
  }
  return [...out];
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
}

/**
 * A fingerprint of everything the planner reads: the CV's profile and the
 * market. Two runs with the same fingerprint would receive the same prompt, so
 * the previous answer is reused instead of asking again.
 */
export function planInputKey(
  profile: Profile,
  market: {
    country?: string;
    currency?: string;
    comp_period?: string;
    sources?: Record<string, { enabled?: boolean }>;
    city_aliases?: Record<string, string>;
    country_names?: string[];
  },
): string {
  // Everything here changes the prompt or the queries the plan produces. A
  // city or an enabled source that changes after the plan was cached would
  // otherwise keep the old queries.
  const cities = [
    ...new Set(
      Object.values(market.city_aliases ?? {}).filter(
        (value) => value !== "Remote" && value !== "Hybrid" && value.length > 2,
      ),
    ),
  ].sort();
  const enabledSources = Object.entries(market.sources ?? {})
    .filter(([, value]) => value?.enabled === true)
    .map(([name]) => name)
    .sort();
  const text = JSON.stringify({
    profile: {
      name: profile.name,
      headline: profile.headline ?? "",
      experience: profile.experience,
      current_title: profile.current_title ?? "",
      previous_titles: profile.previous_titles ?? [],
      domains: profile.domains ?? [],
      stack: profile.stack ?? [],
      ai_practice: profile.ai_practice ?? [],
      people_management: profile.people_management ?? [],
      education: profile.education ?? null,
      languages: profile.languages ?? null,
    },
    market: {
      country: market.country ?? "",
      currency: market.currency ?? "",
      period: market.comp_period ?? "",
      countryNames: [...(market.country_names ?? [])].sort(),
      cities,
      enabledSources,
    },
  });
  // A small deterministic hash: the key is stored in `meta`, not audited.
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `v1:${(hash >>> 0).toString(16)}:${text.length}`;
}

export function parsePlan(reply: string, capabilities: Capabilities): RunPlan {
  const parsed = extractJson(reply) as Record<string, unknown> | null;
  if (!parsed) throw new Error("the planner returned no JSON");

  const fieldRaw = (parsed.field ?? {}) as Record<string, unknown>;
  const label = text(fieldRaw.label, 60);
  const id = slug(text(fieldRaw.id, 40) || label);
  if (!label || !id) throw new Error("the plan has no field");

  const trackRaw = Array.isArray(parsed.tracks) ? parsed.tracks : [];
  const tracks: Track[] = [];
  trackRaw.slice(0, 4).forEach((raw, index) => {
    const rec = (raw ?? {}) as Record<string, unknown>;
    const trackLabel = text(rec.label, 60);
    const key = slug(text(rec.key, 40) || trackLabel);
    const include = list(rec.title_include, 80, 20);
    if (!key || !trackLabel || include.length < 2) return;
    const weight = Number(rec.weight);
    // A substring exclusion can delete a leadership title it is contained in:
    // "software engineer" matches "software engineering manager".
    const exclude = list(rec.title_exclude, 80, 20).filter(
      (term) =>
        !include.some((phrase) => phrase.includes(term)) &&
        !/\b(engineer|developer|programmer|qa)\b/.test(term),
    );
    tracks.push({
      key,
      label: trackLabel,
      enabled: true,
      weight: Number.isFinite(weight) ? Math.min(1.5, Math.max(0.5, weight)) : 1,
      order: index + 1,
      brief: text(rec.brief, 600),
      title_include: include,
      title_exclude: exclude,
      level_tokens: list(rec.level_tokens, 40, 10),
      domain_tokens: list(rec.domain_tokens, 40, 10),
      function_tokens: list(rec.function_tokens, 40, 10),
      field: id,
    });
  });
  if (!tracks.length) throw new Error("the plan has no usable track");

  // The adapters are capabilities, not a judgement: a model that lists one
  // platform would silently skip the other six. The plan records every adapter
  // the build implements, and collection reads them all.
  const sources = [...capabilities.sources];

  const filters = (parsed.filters ?? {}) as Record<string, unknown>;
  const discovery = (parsed.discovery ?? {}) as Record<string, unknown>;

  return {
    version: 1,
    createdAt: new Date().toISOString(),
    field: {
      id,
      label,
      context: text(fieldRaw.context, 400),
      excludeTitles: list(fieldRaw.excludeTitles, 60, 40),
    },
    tracks,
    filters: {
      locationPolicy: text(filters.locationPolicy, 300),
      seniorityPolicy: text(filters.seniorityPolicy, 300),
      payPolicy: text(filters.payPolicy, 300),
    },
    sources,
    discovery: { queries: list(discovery.queries, 160, 8) },
  };
}

export async function planRun(
  profile: Profile,
  market: Market,
  capabilities: Capabilities,
  chatFn: typeof chat = chat,
): Promise<RunPlan> {
  const user = JSON.stringify({
    country: market.country,
    currency: market.currency,
    cities: Object.values(market.city_aliases ?? {}).filter(
      (city) => city !== "Remote" && city !== "Hybrid",
    ),
    currentTitle: profile.current_title ?? "",
    previousTitles: profile.previous_titles ?? [],
    headline: profile.headline ?? "",
    totalYears: profile.experience.total_years,
    managementYears: profile.experience.management_years,
    maxTeamSize: profile.experience.max_team_size ?? null,
    peopleManagement: profile.people_management ?? [],
    domains: profile.domains ?? [],
    stack: profile.stack ?? [],
    interests: profile.interests ?? [],
    languages: profile.languages ?? {},
    availableSources: capabilities.sources,
  });

  // Reasoning models can spend a small budget before writing anything, and a
  // prose preamble happens. One retry with a larger budget and a blunt
  // instruction is cheaper than failing the plan.
  const reply: ChatResult = await chatFn(SYSTEM, user, 6144);
  let plan: RunPlan;
  try {
    plan = parsePlan(reply.text, capabilities);
  } catch (first) {
    const retry: ChatResult = await chatFn(
      `${SYSTEM}\nReturn ONLY the JSON object. No prose, no fences. Keep it compact: 8 title phrases per list, briefs under 200 characters.`,
      user,
      16_384,
    );
    try {
      plan = parsePlan(retry.text, capabilities);
    } catch {
      throw new Error(
        `${(first as Error).message}; finish ${retry.finishReason ?? "?"}; reply starts: ${
          retry.text.trim().slice(0, 120) || "(empty)"
        }`,
      );
    }
  }

  // A second pass fills gaps in the exclusions; a failure keeps the plan.
  try {
    return await auditExclusions(profile, plan, chatFn);
  } catch {
    return plan;
  }
}

const AUDIT = `You audit the exclusions of one job-search plan.
The candidate targets: the CV profile below. The field and its tracks are given.
Return ONLY JSON: {"excludeTitles":["..."]}

Rules:
1. Additions only: phrases that mean a role OUTSIDE this candidate's field and are missing from the current exclusions.
2. Cover the market's words for corporate IT and MIS, internal support and help desk, and security administration that is not security engineering.
3. Never exclude software, platform, data or security ENGINEERING roles.
4. Short lowercase phrases in the market's languages; never a bare word like manager, engineer, lead or developer.
5. At most 15 phrases. An empty list is a valid answer.`;

export function parseExclusions(reply: string): string[] {
  const parsed = extractJson(reply) as { excludeTitles?: unknown } | null;
  if (!parsed || !Array.isArray(parsed.excludeTitles)) return [];
  const banned = new Set(["manager", "engineer", "lead", "developer", "director", "head"]);
  const out = new Set<string>();
  for (const item of parsed.excludeTitles) {
    if (typeof item !== "string") continue;
    const term = item.trim().toLowerCase().slice(0, 60);
    if (term.length < 2 || banned.has(term)) continue;
    out.add(term);
    if (out.size >= 15) break;
  }
  return [...out];
}

/** A second model pass that fills gaps in the field exclusions. */
export async function auditExclusions(
  profile: Profile,
  plan: RunPlan,
  chatFn: typeof chat = chat,
): Promise<RunPlan> {
  const user = JSON.stringify({
    currentTitle: profile.current_title ?? "",
    previousTitles: profile.previous_titles ?? [],
    domains: profile.domains ?? [],
    stack: profile.stack ?? [],
    field: { label: plan.field.label, context: plan.field.context },
    tracks: plan.tracks.map((track) => ({
      label: track.label,
      include: track.title_include,
      domains: track.domain_tokens ?? [],
    })),
    currentExclusions: plan.field.excludeTitles,
  });

  const reply: ChatResult = await chatFn(AUDIT, user, 1024);
  const additions = parseExclusions(reply.text);
  if (!additions.length) return plan;

  const merged = [...plan.field.excludeTitles];
  for (const term of additions) {
    if (!merged.includes(term)) merged.push(term);
  }
  return { ...plan, field: { ...plan.field, excludeTitles: merged.slice(0, 40) } };
}

export function savePlan(plan: RunPlan): void {
  writeFileSync(
    join(configDir(), "run-plan.json"),
    JSON.stringify(plan, null, 2),
    "utf8",
  );
}

export function loadPlan(): RunPlan | null {
  try {
    const raw = JSON.parse(readFileSync(join(configDir(), "run-plan.json"), "utf8")) as RunPlan;
    return raw?.version === 1 ? raw : null;
  } catch {
    return null;
  }
}

/**
 * The profile and tracks a command should use: the plan when there is one,
 * otherwise the stored catalog (legacy and no-CV paths).
 */
export function plannedProfile(profile: Profile): { profile: Profile; tracks: Track[] } {
  const plan = loadPlan();
  if (plan) return { profile: { ...profile, field: plan.field.id }, tracks: plan.tracks };
  return { profile, tracks: loadTracks() };
}

/** Plans are advice, not authority: an unusable one must not start a run. */
export function planSummary(plan: RunPlan): string {
  return [
    `${plan.field.label}: ${plan.tracks.map((t) => t.label).join(" · ")}`,
    `sources ${plan.sources.join(", ")}`,
    `${plan.discovery.queries.length} queries`,
  ].join(" | ");
}

export function warnPlan(plan: RunPlan): void {
  warn(planSummary(plan));
}
