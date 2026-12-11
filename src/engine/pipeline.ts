import type { Db } from "../storage/db.ts";
import {
  listBoards,
  finishRun,
  markEvaluated,
  recordLearningRun,
  attemptedNames,
  recordAttempts,
  recordBoardYield,
  reviveProductiveBoards,
  saveScores,
  getMeta,
  setMeta,
  saveShadowScores,
  shadowedJobIds,
  startRun,
  stats,
  topScored,
  unscoredJobs,
  upsertBoards,
  upsertJobs,
} from "../storage/db.ts";
import {
  enabledTracksForFields,
  fieldsForProfile,
  loadMarket,
  loadProfile,
  loadTracks,
  profileHash,
} from "./config.ts";
import { collect, enabledSourceNames, SOURCES } from "./ingest/index.ts";
import { loadPlan, planInputKey, planRun, savePlan } from "./plan.ts";
import { discoverBeforeRun } from "./auto-discover.ts";
import { boardToCompany } from "./discovery.ts";
import { hardFilter } from "./filter/rules.ts";
import { combineScoreOutcomes } from "./score/merge.ts";
import { scoreJobs } from "./score/rerank.ts";
import type { ScoreRequest } from "./score/rerank.ts";
import { provider } from "./score/llm.ts";
import { discoverFromList } from "./discover-list.ts";
import { israelHighTechCompanies, ISRAEL_HIGH_TECH_DIRECTORY } from "./company-list.ts";
import { buildLearning, hasLearning, LEARNING_VERSION, renderLearning } from "./learn.ts";
import { renderDigest, writeDigest } from "./deliver/digest.ts";
import { pushTelegram } from "./deliver/telegram.ts";
import { configDir, env, log, numEnv, nowIso, setRunSignal, warn } from "./util.ts";
import { backupIfNeeded } from "../storage/backup.ts";
import { join } from "node:path";
import type { SourceError } from "./types.ts";

/**
 * The seams the run path is built from. Production passes nothing and gets the
 * real implementations; tests pass stubs, which is why this file can now be
 * exercised without a network, a model key or a real market.
 */
/** Thrown when the caller aborts a run; not a failure of the engine. */
export class RunCancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "RunCancelled";
  }
}

/** A stop is not a failure, and must never be recorded as one. */
export function isRunAbort(signal: AbortSignal | undefined, error: unknown): boolean {
  if (signal?.aborted) return true;
  return (error as Error | undefined)?.name === "AbortError";
}

/** Stages are bounded: the check happens between them, never inside a call. */
function stopIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new RunCancelled();
}

/** Company names compare without punctuation or case. */
const normName = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, "");

export interface PipelineDeps {
  /** Aborts between stages and between scoring batches. */
  signal?: AbortSignal;
  collect: typeof collect;
  scoreJobs: typeof scoreJobs;
  provider: typeof provider;
  hardFilter: typeof hardFilter;
  loadMarket: typeof loadMarket;
  loadProfile: typeof loadProfile;
  loadTracks: typeof loadTracks;
  renderDigest: typeof renderDigest;
  writeDigest: typeof writeDigest;
  pushTelegram: typeof pushTelegram;
  discoverFromList: typeof discoverFromList;
  companyList: typeof israelHighTechCompanies;
  plan: typeof planRun;
}

const realDeps: PipelineDeps = {
  collect,
  scoreJobs,
  provider,
  hardFilter,
  loadMarket,
  loadProfile,
  loadTracks,
  renderDigest,
  writeDigest,
  pushTelegram,
  discoverFromList,
  companyList: israelHighTechCompanies,
  plan: planRun,
};

const withDeps = (overrides?: Partial<PipelineDeps>): PipelineDeps => ({
  ...realDeps,
  ...overrides,
});

export interface CollectSummary {
  fetched: number;
  inserted: number;
  updated: number;
  rescored: number;
  errors: SourceError[];
  perSource: Record<string, number>;
}

export async function runCollect(
  db: Db,
  deps: Partial<PipelineDeps> = {},
): Promise<CollectSummary> {
  const d = withDeps(deps);
  const market = d.loadMarket();

  // Every run searches for companies before collecting: the directory is the
  // inventory, and the plan supplies at most eight queries for it.
  try {
    await discoverBeforeRun(db, market);
  } catch (error) {
    warn(`automatic discovery skipped: ${(error as Error).message}`);
  }

  // A board retired by the old rule has postings but was disabled; re-enable it
  // before reading the directory, so this run collects it.
  reviveProductiveBoards(db);

  // The tenant directory is the only source: filled by discovery, never edited
  // by hand.
  const companies = listBoards(db).map((board) => boardToCompany(board));

  if (!companies.length) {
    warn("the tenant directory is empty — nothing to collect.");
    warn('Run: npm run discover-web -- --bands "1-20"');
  }

  // Every adapter the market enables is read; the plan cannot narrow it.
  // Keyword-driven feeds still need the model's own words, not a list here.
  const plan = loadPlan();
  const keywords = plan ? [plan.field.label, ...plan.tracks.map((track) => track.label)] : [];
  const { jobs, errors, perSource } = await d.collect(companies, market, db, keywords);
  const { inserted, updated, rescored } = upsertJobs(db, jobs);

  log(`collected ${jobs.length} postings from ${Object.keys(perSource).length} source(s)`);
  for (const [name, count] of Object.entries(perSource)) {
    log(`  ${name.padEnd(12)} ${count}`);
  }
  log(`  new ${inserted} · updated ${updated} · needs re-score ${rescored}`);

  if (errors.length) {
    warn(`${errors.length} source error(s):`);
    for (const e of errors.slice(0, 10)) warn(`  ${e.source}: ${e.message}`);
  }

  return { fetched: jobs.length, inserted, updated, rescored, errors, perSource };
}

export interface ScoreSummary {
  evaluated: number;
  eligible: number;
  scored: number;
  failed: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  rejectReasons: Record<string, number>;
}

export async function runScore(
  db: Db,
  deps: Partial<PipelineDeps> = {},
): Promise<ScoreSummary> {
  const d = withDeps(deps);
  const profile = d.loadProfile();
  const plan = loadPlan();
  const tracks = plan
    ? plan.tracks.filter((track) => track.enabled)
    : enabledTracksForFields(d.loadTracks(), fieldsForProfile(profile));
  const scheduled = plan ? { ...profile, field: plan.field.id } : profile;
  const field = plan?.field;
  const pHash = profileHash(scheduled, tracks);

  // No score reuse. Every run re-filters and re-scores the whole directory, so
  // a profile, track or prompt change is reflected in the same run. The stored
  // rows are this run's result, not a cache of an earlier one.
  db.prepare("DELETE FROM scores").run();
  db.prepare("DELETE FROM rejects").run();
  db.exec("UPDATE jobs SET evaluated = 0");

  const jobs = unscoredJobs(db, 1_000_000);

  const summary: ScoreSummary = {
    evaluated: jobs.length,
    eligible: 0,
    scored: 0,
    failed: 0,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
    rejectReasons: {},
  };

  if (!jobs.length) {
    log("nothing new to score");
    return summary;
  }

  // Every posting is judged by the model. A score of 0 means "not for this
  // candidate" and is dropped; anything above it is shown, best first.
  const requests: ScoreRequest[] = jobs.map((job) => ({
    job,
    tracks: tracks.map((track) => track.key),
  }));
  summary.eligible = requests.length;

  markEvaluated(
    db,
    jobs.map((j) => j.id),
  );

  log(`evaluated ${summary.evaluated} posting(s) · every one is scored`);

  if (!requests.length) return summary;

  if (!d.provider()) {
    warn("no LLM key configured — filtering only, nothing scored.");
    warn("set ANTHROPIC_API_KEY or OPENAI_API_KEY in .env");
    return summary;
  }

  const learning = buildLearning(db, scheduled, tracks);
  // Constraints or preferences alone are learning too: a confirmed note must
  // reach the scorer even before there are enough labels for examples.
  const usingLearning = hasLearning(learning, tracks.map((t) => t.key));
  if (usingLearning) {
    const parts: string[] = [];
    if (learning.applied || learning.skipped) {
      parts.push(`${learning.applied} applied and ${learning.skipped} skipped postings`);
    }
    if (learning.constraints.length) {
      parts.push(`${learning.constraints.length} confirmed constraint(s)`);
    }
    log(`learning from ${parts.join(" and ")}`);
  }

  // One sample is the default. Two halves the model's run-to-run noise at
  // twice the cost, which is the user's trade to make, not a silent default.
  const samples = Math.min(3, Math.max(1, numEnv("SCORE_SAMPLES", 1)));
  const scoreOptions = {
    // Every posting is scored, so the batching is what keeps a run finite.
    batchSize: numEnv("BATCH_SIZE", 20),
    concurrency: numEnv("LLM_CONCURRENCY", 4),
    learning: usingLearning ? learning : undefined,
    field,
    signal: d.signal,
  };

  const scoreWithSamples = async (
    reqs: typeof requests,
    opts: Parameters<typeof scoreJobs>[3],
  ) => {
    if (samples === 1) return d.scoreJobs(reqs, tracks, scheduled, opts);
    const runs = [];
    for (let i = 0; i < samples; i++) {
      runs.push(await d.scoreJobs(reqs, tracks, scheduled, opts));
    }
    return combineScoreOutcomes(runs);
  };

  const outcome = await scoreWithSamples(requests, scoreOptions);

  // A bounded shadow pass: the same postings scored without learning, so the
  // comparison in `eval` has something to compare against. Off unless enabled,
  // because it doubles the cost of the postings it touches. Only postings that
  // really were scored with learning are worth a baseline twin.
  const shadowCount = outcome.learnedJobIds.size ? numEnv("LEARNING_SHADOW", 0) : 0;
  if (shadowCount > 0 && outcome.scores.length) {
    // Prefer postings that have no baseline twin yet. Taking the first N every
    // run would shadow the same ten forever, and the comparison needs twenty
    // pairs before it may report an interval.
    const alreadyShadowed = new Set(shadowedJobIds(db, LEARNING_VERSION));
    const learnedRequests = requests.filter((r) => outcome.learnedJobIds.has(r.job.id));
    const shadowRequests = [
      ...learnedRequests.filter((r) => !alreadyShadowed.has(r.job.id)),
      ...learnedRequests.filter((r) => alreadyShadowed.has(r.job.id)),
    ].slice(0, shadowCount);
    if (shadowRequests.length) {
      const shadowOptions = {
        batchSize: numEnv("BATCH_SIZE", 6),
        concurrency: 1,
      };
      const baseline = await scoreWithSamples(shadowRequests, shadowOptions);

      if (baseline.scores.length) {
        saveShadowScores(db, baseline.scores, baseline.model, LEARNING_VERSION);
        log(`shadow-scored ${baseline.scores.length} posting(s) without learning`);
      }
    }
  }

  if (usingLearning && outcome.scores.length && !outcome.learnedJobIds.size) {
    warn(
      "nothing learned applies to the tracks in this batch; every score was written as baseline",
    );
  }

  if (outcome.scores.length) {
    // Split the run: a batch whose prompt carried no learned evidence is a
    // baseline score and must not be counted in the comparison.
    const learnedScores = outcome.scores.filter((s) => outcome.learnedJobIds.has(s.jobId));
    const baselineScores = outcome.scores.filter((s) => !outcome.learnedJobIds.has(s.jobId));
    if (baselineScores.length) {
      saveScores(db, baselineScores, outcome.model, pHash);
    }
    if (learnedScores.length) {
      saveScores(db, learnedScores, outcome.model, pHash, {
        variant: "learned",
        learningAt: nowIso(),
        version: LEARNING_VERSION,
      });
    }

    if (learnedScores.length) {
      // The exact block that reached the model, so a past score can be
      // explained rather than guessed at.
      recordLearningRun(db, {
        labels: learning.applied + learning.skipped,
        version: LEARNING_VERSION,
        payload: renderLearning(
          learning,
          tracks.map((t) => t.key),
        ),
      });
    }
  }
  if (samples > 1 && "spread" in outcome) {
    log(
      `averaged ${samples} samples · mean distance from the reported score ` +
        `${(outcome as { spread: number }).spread} points`,
    );
  }
  summary.scored = new Set(outcome.scores.map((s) => s.jobId)).size;
  summary.failed = outcome.failed.length;
  summary.tokensIn = outcome.tokensIn;
  summary.tokensOut = outcome.tokensOut;
  summary.costUsd = outcome.costUsd;

  const costNote =
    outcome.allowanceUsd > 0
      ? `$${outcome.allowanceUsd.toFixed(4)} of plan allowance`
      : `~$${outcome.costUsd.toFixed(3)}`;

  log(
    `scored ${summary.scored} posting(s)${summary.failed ? `, ${summary.failed} failed` : ""} ` +
      `· ${outcome.tokensIn + outcome.tokensOut} tokens · ${costNote}`,
  );
  for (const f of outcome.failed.slice(0, 5)) warn(`  ${f.job.company} — ${f.job.title}: ${f.reason}`);

  return summary;
}

export interface DigestSummary {
  matches: number;
  path?: string;
  pushed: boolean;
}

export async function runDigest(db: Db, deps: Partial<PipelineDeps> = {}): Promise<DigestSummary> {
  const d = withDeps(deps);
  const profile = d.loadProfile();
  const plan = loadPlan();
  const tracks = plan
    ? plan.tracks.filter((track) => track.enabled)
    : enabledTracksForFields(d.loadTracks(), fieldsForProfile(profile));
  const minScore = numEnv("MIN_SCORE", 65);
  const maxRows = numEnv("MAX_DIGEST_ROWS", 15);

  const jobs = topScored(db, { minScore, limit: 200 });
  const markdown = d.renderDigest(jobs, tracks, { minScore, maxRows });
  const path = d.writeDigest(markdown);
  const pushed = await d.pushTelegram(
    [...jobs].sort((a, b) => b.score - a.score).slice(0, 5),
    5,
  );

  log(`${jobs.length} match(es) at or above ${minScore}${pushed ? " · pushed to telegram" : ""}`);
  return { matches: jobs.length, path, pushed };
}

export async function runAll(
  db: Db,
  deps: Partial<PipelineDeps> = {},
): Promise<{
  collected: number;
  inserted: number;
  evaluated: number;
  eligible: number;
  scored: number;
  costUsd: number;
  matches: number;
  digest?: string;
  seconds: number;
  sources: number;
}> {
  const d = withDeps(deps);
  const startedAt = nowIso();
  const startedAtMs = Date.now();
  const stage: Record<string, number> = {};
  let mark = startedAtMs;
  const lap = (name: string) => {
    const now = Date.now();
    stage[name] = now - mark;
    mark = now;
  };
  const runId = startRun(db);
  let collected = 0;
  let inserted = 0;
  let filtered = 0;
  let evaluated = 0;
  let eligible = 0;
  let scored = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
  let errors: SourceError[] = [];
  let digestMatches = 0;
  let digestPath: string | undefined;
  let sourcesRead: Record<string, number> = {};

  // Every HTTP call of this run reads the signal, so a stop cancels the request
  // in flight instead of waiting for the stage to finish.
  setRunSignal(d.signal ?? null);
  try {
    stopIfCancelled(d.signal);
    // Plan this run with the model before touching the directory. A failure
    // keeps the previous plan; the run is not blocked by a bad reply.
    let planFailed: string | null = null;
    try {
      const profile = d.loadProfile();
      const market = d.loadMarket();
      const key = planInputKey(profile, market, enabledSourceNames(market));
      const previous = loadPlan();
      const reuse = previous !== null && getMeta(db, "plan.key") === key && env("REPLAN") !== "1";
      if (reuse) {
        // Same CV, same market, same prompt: asking again would buy the same
        // answer and cost a minute.
        log("plan: reused · the CV and the market are unchanged");
      } else {
        const plan = await d.plan(profile, market, {
          sources: SOURCES.map((source) => source.name),
          countries: [market.country],
        });
        savePlan(plan);
        setMeta(db, "plan.key", key);
        setMeta(db, "plan.error", "");
        log(`plan: ${plan.field.label} · ${plan.tracks.map((t) => t.label).join(" · ")}`);
      }
    } catch (err) {
      // A stop is not a plan failure: the previous plan is still the right one,
      // and "signal is aborted" must never reach the page as a planner error.
      if (isRunAbort(d.signal, err)) throw err;
      planFailed = (err as Error).message;
      warn(`run plan not generated: ${planFailed}`);
      setMeta(db, "plan.error", `${new Date().toISOString()} ${planFailed}`);
    }

    // Without a plan there is no target. Falling back to the legacy catalog
    // crashed on a tracks file that no longer has a field's tracks; say so
    // instead, and do not spend a collection on a search nobody defined.
    if (!loadPlan()) {
      throw new Error(
        `no plan — the run needs a target${planFailed ? `: ${planFailed}` : ""}`,
      );
    }

    lap("plan");
    // One consistent snapshot, kept only when the candidate's decisions or
    // confirmed rules changed, with a weekly floor. Jobs are refetchable and
    // scores recomputed, so a copy of those on every run was mostly waste.
    const backup = backupIfNeeded(db, join(configDir(), "backups"));
    if (backup.path) log(`backup: ${backup.path} (${backup.reason})`);
    else log("backup: not needed · decisions unchanged");
    stopIfCancelled(d.signal);

    // Optional: grow the directory before collecting, so a new board is used
    // in the same run. Names probed before are skipped, so this is a one-off
    // cost rather than a daily sweep of every company ever seen.
    if (numEnv("DISCOVER_ON_RUN", 0) > 0) {
      const boards = listBoards(db, false);
      const skip = new Set([
        ...boards.map((b) => normName(b.name)),
        ...[...attemptedNames(db)].map(normName),
      ]);
      const found = await d.discoverFromList({
        limit: numEnv("DISCOVER_LIMIT", 40),
        skip,
      });
      const fresh = found.hits.filter(
        (h) => !boards.some((b) => b.ats === h.source && b.ident === h.ident),
      );
      if (fresh.length) {
        upsertBoards(
          db,
          fresh.map((h) => ({ ats: h.source, ident: h.ident, name: h.name })),
        );
      }
      recordAttempts(db, found.checked);
      log(`discovery: ${found.probed} company(ies) checked · ${fresh.length} new board(s)`);
    }

    // A public list of Israeli employers, in addition to whatever discovery
    // already found. Names already in the directory are skipped; the rest are
    // probed against every ATS that can be addressed by a slug. No attempts are
    // remembered: the list is the input, so it is read in full on every run.
    if (env("COMPANY_LIST") === "1" && d.loadMarket().country === "IL") {
      try {
        const listed = await d.companyList();
        const boards = listBoards(db, false);
        const knownNames = new Set(boards.map((b) => normName(b.name)));
        const names = listed
          .map((company) => company.name)
          .filter((name) => name && !knownNames.has(normName(name)));
        const domains = new Map(
          listed
            .filter((company) => company.domain)
            .map((company) => [normName(company.name), company.domain!] as const),
        );
        if (names.length) {
          log(`company list: ${names.length} name(s) from ${ISRAEL_HIGH_TECH_DIRECTORY}`);
          const found = await d.discoverFromList({
            names,
            domains,
            limit: names.length,
            concurrency: 10,
          });
          const ids = new Set(boards.map((b) => `${b.ats}:${b.ident}`));
          const fresh = found.hits.filter((h) => !ids.has(`${h.source}:${h.ident}`));
          if (fresh.length) {
            upsertBoards(
              db,
              fresh.map((h) => ({ ats: h.source, ident: h.ident, name: h.name })),
            );
          }
          log(`company list: ${found.probed} checked · ${fresh.length} new board(s)`);
          if (found.errors.length) {
            warn(`company list: ${found.errors.length} name(s) failed to probe`);
          }
        }
      } catch (error) {
        warn(`company list skipped: ${(error as Error).message}`);
      }
    }

    stopIfCancelled(d.signal);
    lap("board");
    const c = await runCollect(db, d);
    lap("collect");
    collected = c.fetched;
    inserted = c.inserted;
    errors = c.errors;
    sourcesRead = c.perSource;

    stopIfCancelled(d.signal);
    const s = await runScore(db, d);
    lap("score");
    filtered = s.evaluated - s.eligible;
    evaluated = s.evaluated;
    eligible = s.eligible;
    scored = s.scored;
    tokensIn = s.tokensIn;
    tokensOut = s.tokensOut;
    costUsd = s.costUsd;

    stopIfCancelled(d.signal);
    const digest = await runDigest(db, d);
    lap("digest");
    digestMatches = digest.matches;
    digestPath = digest.path;

    const yields = recordBoardYield(db, {
      at: nowIso(),
      runStart: startedAt,
      threshold: numEnv("MIN_SCORE", 65),
      scored: scored > 0,
    });
    if (yields.retired.length) {
      warn(
        `${yields.retired.length} board(s) retired after 14 runs with no eligible posting: ` +
          yields.retired.slice(0, 5).join(", "),
      );
    }

    const st = stats(db);
    const seconds = ((Date.now() - startedAtMs) / 1000).toFixed(1);
    const parts = Object.entries(stage).map(([name, ms]) => `${name} ${(ms / 1000).toFixed(1)}s`);
    log(`\nstage times · ${parts.join(" · ")} · total ${seconds}s`);
    log(
      `\nrun complete · ${st.jobs} postings known · ${st.scored} scores · ${st.decisions} labelled`,
    );
  } catch (err) {
    warn(`run failed: ${(err as Error).message}`);
    finishRun(db, runId, {
      collected,
      newJobs: inserted,
      filtered,
      scored,
      tokensIn,
      tokensOut,
      costUsd,
      errors: [...errors, { source: "run", message: (err as Error).message }],
    });
    setRunSignal(null);
    throw err;
  }

  setRunSignal(null);
  finishRun(db, runId, {
    collected,
    newJobs: inserted,
    filtered,
    scored,
    tokensIn,
    tokensOut,
    costUsd,
    errors,
  });

  return {
    collected,
    inserted,
    evaluated,
    eligible,
    scored,
    costUsd,
    matches: digestMatches,
    digest: digestPath,
    seconds: (Date.now() - startedAtMs) / 1000,
    sources: Object.keys(sourcesRead).length,
  };
}
