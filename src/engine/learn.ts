import { createHash } from "node:crypto";
import type { Constraint, Db } from "../storage/db.ts";
import { listConstraints } from "../storage/db.ts";
import { fieldsForProfile, tracksForField } from "./config.ts";
import type { Profile, Track } from "./config.ts";
import { describeConstraint } from "./notes.ts";
import type { ConstraintKind } from "./notes.ts";
import { isNegative, isPositive } from "./labels.ts";

export interface LearningExample {
  title: string;
  company: string;
  score: number;
  reasons: string[];
}

export interface TrackCalibration {
  track: string;
  applied: number;
  skipped: number;
  appliedMedian?: number;
  skippedMedian?: number;
}

export interface TrackExamples {
  applied: LearningExample[];
  skipped: LearningExample[];
}

export interface Preference {
  term: string;
  /** How many labelled postings mentioned it in each group. */
  applied: number;
  skipped: number;
  /** Applied rate among postings that mention it, 0..1. */
  appliedRate: number;
  /** Applied rate among all labelled postings — the comparison. */
  baselineRate: number;
}

export interface LearningProfile {
  applied: number;
  skipped: number;
  /** Whether the sample is large enough to say anything about the score scale. */
  enoughLabels: boolean;
  /** Terms that appeared disproportionately in the postings the user applied to. */
  preferences: Preference[];
  /** Constraints stated in notes and **confirmed by the user**. */
  constraints: Constraint[];
  /** Examples scoped to the track being scored, not to the whole history. */
  byTrack: Record<string, TrackExamples>;
  trackCalibration: TrackCalibration[];
  /** Only set when the two distributions separate enough to mean anything. */
  suggestedMinScore?: number;
  appliedExamples: LearningExample[];
  skippedExamples: LearningExample[];
}

/** Below this, any pattern is noise. Two examples are not a preference. */
const MIN_APPLIED = 5;
const MIN_SKIPPED = 10;
/** A gap smaller than this cannot justify moving a threshold. */
const MIN_GAP = 8;
const MAX_EXAMPLES = 3;
/** A track needs its own sample before it gets its own examples. */
const MIN_TRACK = 3;
/** A term must appear in this many labelled postings before it means anything. */
const MIN_TERM = 4;
/** A rate difference smaller than this is indistinguishable from noise. */
const MIN_LIFT = 0.3;
const MAX_PREFERENCES = 3;

/**
 * A fingerprint of the derivation rules, not of the labels.
 *
 * Scores produced under different rules are not comparable, so changing any of
 * these gates changes the version, which makes `eval` ignore old pairs instead
 * of quietly averaging two different methods together.
 */
export const LEARNING_VERSION = createHash("sha256")
  .update(
    JSON.stringify({
      minApplied: MIN_APPLIED,
      minSkipped: MIN_SKIPPED,
      minGap: MIN_GAP,
      minTrack: MIN_TRACK,
      minTerm: MIN_TERM,
      minLift: MIN_LIFT,
      maxExamples: MAX_EXAMPLES,
      maxPreferences: MAX_PREFERENCES,
      signals: ["calibration", "examples", "preferences", "constraints"],
    }),
  )
  .digest("hex")
  .slice(0, 8);

function median(values: number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function tokens(value: string): Set<string> {
  return new Set((value.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []));
}

/** Overlap of two short texts, normalised so long text is not rewarded. */
function similarity(a: string, b: string): number {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const t of left) if (right.has(t)) shared++;
  return shared / Math.sqrt(left.size * right.size);
}

function parseReasons(raw: string): string[] {
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.map(String).slice(0, 2) : [];
  } catch {
    return [];
  }
}

type Row = Record<string, unknown>;

/**
 * Everything the agent can honestly conclude from the labels so far.
 *
 * This is measurement, not training: no weights change, no prompt is rewritten
 * from a handful of clicks. What it produces is calibration evidence — where
 * this user's applications actually sit against the score scale — plus a few
 * of their own decisions as worked examples.
 */
export function buildLearning(
  db: Db,
  profile?: Profile,
  tracks?: Track[],
): LearningProfile {
  const all = db
    .prepare(
      `SELECT d.label AS label, d.job_id AS jobId, s.track AS track, s.score AS score,
              s.reasons AS reasons, j.title AS title, j.company AS company,
              j.description AS description
       FROM decisions d
       JOIN scores s ON s.job_id = d.job_id
       JOIN jobs j ON j.id = d.job_id`,
    )
    .all() as Row[];

  // Decisions are per posting, and a posting carries scores for its field's
  // tracks. Reading every track would let a Hi-Tech threshold or example reach
  // a Finance prompt after the user switches field.
  const fieldKeys =
    profile && tracks?.length
      ? new Set(
          fieldsForProfile(profile).flatMap((field) =>
            tracksForField(tracks, field).map((track) => track.key),
          ),
        )
      : null;
  const rows = fieldKeys ? all.filter((row) => fieldKeys.has(String(row.track))) : all;

  const applied = rows.filter((r) => isPositive(String(r.label)));
  const skipped = rows.filter((r) => isNegative(String(r.label)));
  // A posting can carry a score in two tracks; the user still made one decision.
  const appliedJobs = new Set(applied.map((r) => String(r.jobId)));
  const skippedJobs = new Set(skipped.map((r) => String(r.jobId)));

  const trackKeys = [...new Set(rows.map((r) => String(r.track)))].sort();
  const trackCalibration: TrackCalibration[] = trackKeys.map((track) => {
    const a = applied.filter((r) => r.track === track).map((r) => Number(r.score));
    const s = skipped.filter((r) => r.track === track).map((r) => Number(r.score));
    return {
      track,
      applied: a.length,
      skipped: s.length,
      appliedMedian: median(a),
      skippedMedian: median(s),
    };
  });

  const allApplied = applied.map((r) => Number(r.score));
  const allSkipped = skipped.map((r) => Number(r.score));
  const appliedMedian = median(allApplied);
  const skippedMedian = median(allSkipped);

  let suggestedMinScore: number | undefined;
  if (
    appliedJobs.size >= MIN_APPLIED &&
    skippedJobs.size >= MIN_SKIPPED &&
    appliedMedian !== undefined &&
    skippedMedian !== undefined
  ) {
    const gap = appliedMedian - skippedMedian;
    if (gap >= MIN_GAP) {
      suggestedMinScore = Math.round(skippedMedian + gap / 2);
    }
  }

  const toExample = (r: Row): LearningExample => ({
    title: String(r.title),
    company: String(r.company),
    score: Number(r.score),
    reasons: parseReasons(String(r.reasons ?? "[]")),
  });

  /**
   * Nearest the posting being scored first (lexical overlap with the track's
   * brief), then nearest that group's median. The first term keeps examples
   * relevant; the second keeps outliers out.
   */
  const pick = (rows: Row[], query: string, count: number, minimum: number): LearningExample[] => {
    if (rows.length < minimum) return [];
    const scores = rows.map((r) => Number(r.score));
    const centre = median(scores) ?? 0;
    return [...rows]
      .sort((a, b) => {
        const sa = similarity(`${a.title} ${a.company}`, query);
        const sb = similarity(`${b.title} ${b.company}`, query);
        if (sb !== sa) return sb - sa;
        return Math.abs(Number(a.score) - centre) - Math.abs(Number(b.score) - centre);
      })
      .slice(0, count)
      .map(toExample);
  };

  const byTrack: Record<string, TrackExamples> = {};
  // The global gate comes first: per-track detail is a refinement of a sample
  // that is already large enough to say anything at all.
  const enoughOverall =
    appliedJobs.size >= MIN_APPLIED && skippedJobs.size >= MIN_SKIPPED;
  for (const track of enoughOverall ? trackKeys : []) {
    const trackRows = rows.filter((r) => r.track === track);
    const trackApplied = trackRows.filter((r) => isPositive(String(r.label)));
    const trackSkipped = trackRows.filter((r) => isNegative(String(r.label)));
    byTrack[track] = {
      applied: pick(trackApplied, track, MAX_EXAMPLES, MIN_TRACK),
      skipped: pick(trackSkipped, track, 2, MIN_TRACK),
    };
  }

  // The plan's rule is that no derivation happens below five positive and ten
  // negative decisions. Preferences were the exception, and with four labels
  // they produced "make" as a preference — a build tool, not a preference.
  const preferences =
    profile && enoughOverall ? derivePreferences(rows, profile) : [];

  return {
    applied: appliedJobs.size,
    skipped: skippedJobs.size,
    enoughLabels: enoughOverall,
    preferences,
    constraints: listConstraints(db, "confirmed"),
    byTrack,
    trackCalibration,
    suggestedMinScore,
    // The gate above is counted in postings; the examples come from rows.
    appliedExamples: enoughOverall ? pick(applied, "", MAX_EXAMPLES, 1) : [],
    skippedExamples: enoughOverall ? pick(skipped, "", 2, 1) : [],
  };
}

/**
 * Which of the candidate's own domains and technologies show up in the roles
 * they accept far more often than in the ones they skip.
 *
 * This is correlation in a small sample, so it is reported as a hint and gated
 * on both frequency and lift. A term seen twice is an anecdote.
 */
function derivePreferences(rows: Row[], profile: Profile): Preference[] {
  const applied = rows.filter((r) => isPositive(String(r.label)));
  const skipped = rows.filter((r) => isNegative(String(r.label)));
  // A posting can carry a score in two tracks; the user still made one decision.
  const appliedJobs = new Set(applied.map((r) => String(r.jobId)));
  const skippedJobs = new Set(skipped.map((r) => String(r.jobId)));
  if (!applied.length || !skipped.length) return [];

  // Compared against the decisions that express a preference, not every row:
  // a funnel stage like `rejected` is not a verdict on the role.
  const baselineRate = applied.length / (applied.length + skipped.length);
  const terms = [...new Set([...profile.domains, ...profile.stack])]
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 3);

  const scored: Preference[] = [];
  for (const term of terms) {
    const has = (r: Row) => String(r.description ?? "").toLowerCase().includes(term);
    const a = applied.filter(has).length;
    const s = skipped.filter(has).length;
    if (a + s < MIN_TERM) continue;
    const appliedRate = a / (a + s);
    if (appliedRate - baselineRate < MIN_LIFT) continue;
    scored.push({ term, applied: a, skipped: s, appliedRate, baselineRate });
  }

  return scored
    .sort((a, b) => b.appliedRate - a.appliedRate)
    .slice(0, MAX_PREFERENCES)
    .map((p) => ({
      ...p,
      appliedRate: Math.round(p.appliedRate * 100) / 100,
      baselineRate: Math.round(p.baselineRate * 100) / 100,
    }));
}

/**
 * Rendered into the scoring prompt for the given tracks only. Evidence from a
 * mobile-engineering track says nothing about a director search.
 */
export function renderLearning(learning: LearningProfile | undefined, tracks: string[]): string {
  if (!learning) return "";

  const sections: string[] = [];
  for (const track of tracks) {
    const examples = learning.byTrack[track];
    if (!examples) continue;
    if (!examples.applied.length && !examples.skipped.length) continue;

    const lines: string[] = [`## ${track}`];
    const calibration = learning.trackCalibration.find((t) => t.track === track);
    if (
      calibration?.appliedMedian !== undefined &&
      calibration.skippedMedian !== undefined &&
      calibration.applied >= MIN_TRACK &&
      calibration.skipped >= MIN_TRACK &&
      calibration.appliedMedian - calibration.skippedMedian >= MIN_GAP
    ) {
      lines.push(
        `In this track their applications score around ${calibration.appliedMedian}, ` +
          `their skips around ${calibration.skippedMedian}.`,
        "",
      );
    }
    if (examples.applied.length) {
      lines.push("They applied to:");
      for (const e of examples.applied) lines.push(`- ${e.title} at ${e.company} (${e.score})`);
    }
    if (examples.skipped.length) {
      lines.push("They skipped:");
      for (const e of examples.skipped) lines.push(`- ${e.title} at ${e.company} (${e.score})`);
    }
    sections.push(lines.join("\n"));
  }

  const extra: string[] = [];
  if (learning.preferences.length) {
    extra.push("Roles they accept mention these more often than the ones they skip:");
    extra.push(...learning.preferences.map((p) => `- ${p.term}`));
  }
  if (learning.constraints.length) {
    extra.push("");
    extra.push("They stated these constraints themselves:");
    extra.push(
      ...learning.constraints.map(
        (c) => `- ${describeConstraint(c.kind as ConstraintKind, c.value)} (\"${c.note}\")`,
      ),
    );
  }

  if (!sections.length && !extra.length) return "";

  const hasLabels = learning.applied > 0 || learning.skipped > 0;
  const head = hasLabels
    ? [
        `Learned from this candidate's own decisions (${learning.applied} applied, ${learning.skipped} skipped).`,
        ...(learning.suggestedMinScore === undefined
          ? []
          : [
              `Their applications sit well above their skips; their bar is around ${learning.suggestedMinScore}.`,
            ]),
        "",
        ...sections,
        ...(sections.length && extra.length ? [""] : []),
      ]
    : [];

  return [
    ...head,
    ...extra,
    "",
    "Use this as calibration evidence only. It tells you where their bar sits,",
    "not which of the current jobs to accept.",
  ].join("\n");
}

/**
 * Whether anything from the decisions would actually reach the prompt.
 *
 * A confirmed constraint or a preference is learning even with too few labels
 * for examples, so the gate is the rendered content, not a count.
 */
export function hasLearning(
  learning: LearningProfile | undefined,
  tracks: string[],
): boolean {
  return renderLearning(learning, tracks) !== "";
}
