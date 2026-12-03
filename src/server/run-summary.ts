import type { RunSummary, SearchFailure } from "../shared/api.ts";

export interface RunReport {
  detail?: Record<string, unknown>;
  results?: { matches?: unknown[] };
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const FAILURES = new Set<SearchFailure>(["key", "rate-limit", "network", "other"]);

function failure(value: unknown): SearchFailure | null {
  return typeof value === "string" && FAILURES.has(value as SearchFailure)
    ? (value as SearchFailure)
    : null;
}

/**
 * Turns the report a run wrote into the summary the page receives.
 *
 * One place, so a new action cannot add detail that the page silently drops.
 * A field the report does not have is null, never a guessed zero.
 */
export function summarizeReport(report: RunReport | null): RunSummary | null {
  if (!report) return null;
  const detail = report.detail ?? {};
  return {
    collected: count(detail.collected),
    inserted: count(detail.inserted),
    evaluated: count(detail.evaluated),
    eligible: count(detail.eligible),
    scored: count(detail.scored),
    matches: Array.isArray(report.results?.matches) ? report.results.matches.length : null,
    found: count(detail.found),
    stored: count(detail.stored),
    added: count(detail.added),
    matchedRoles: count(detail.matchedRoles),
    errors: count(detail.errors),
    failure: failure(detail.failure),
  };
}
