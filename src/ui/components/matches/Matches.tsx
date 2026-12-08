import { useEffect, useState } from "react";
import { useIsMutating, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { useFilterStore } from "../../state/filter.ts";
import { keys } from "../../state/queries.ts";
import { useResultsStore } from "../../state/results.ts";
import { useRunStore } from "../../state/run.ts";
import { HiddenPanel } from "../hidden/HiddenPanel.tsx";
import { LearningPanel } from "../learning/LearningPanel.tsx";
import { JobCard } from "./JobCard.tsx";

/**
 * An empty field means "no floor": every scored posting is shown, best first.
 * A default number would decide for the user how much of their market to hide.
 */
function normalise(raw: string): number | null {
  if (!raw.trim()) return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, Math.round(value)));
}

const draftOf = (min: number | null): string => (min === null ? "" : String(min));

export function Matches() {
  const min = useFilterStore((state) => state.min);
  const setMin = useFilterStore((state) => state.setMin);
  const [draft, setDraft] = useState(draftOf(min));
  // A run replaces these cards when it finishes; until then they are the
  // previous answer, so they stay readable but clearly not current.
  const running = useRunStore((state) => state.status === "running");
  const uploading = useIsMutating({ mutationKey: ["profile"] }) > 0;
  const outdated = useResultsStore((state) => state.outdated);
  const stale = running || uploading || outdated;
  // Merely outdated results are still browsable; only live work locks the controls.
  const locked = running || uploading;
  useEffect(() => setDraft(draftOf(min)), [min]);

  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const jobs = useQuery({
    queryKey: keys.jobs(min),
    queryFn: () => api.getJobs(min),
    placeholderData: (previous) => previous,
  });

  const commit = (raw: string) => {
    const next = normalise(raw);
    setDraft(draftOf(next));
    setMin(next);
  };

  const nearFloor = min === null ? 0 : Math.max(0, min - 10);
  const near = useQuery({
    queryKey: keys.jobs(nearFloor),
    queryFn: () => api.getJobs(nearFloor, 100),
    enabled: min !== null && min > 0,
    placeholderData: (previous) => previous,
  });
  const nearJobs =
    min === null
      ? []
      : (near.data?.jobs ?? []).filter((job) => job.score < min && job.score >= nearFloor);

  // The directory is not what the reader sees: a board may be retired while its
  // postings remain. Count what was collected, not how many feeds are enabled.
  const collected = state.data?.stats.jobs ?? 0;
  let hint = "";
  if (jobs.isError) {
    // A dead server must not look like "no matches": say what happened.
    hint = "Could not reach the server. Is it still running?";
  } else if (jobs.data) {
    const matches = jobs.data.total;
    if (collected === 0) {
      hint = "Nothing collected yet — press Find jobs to read the directory.";
    } else if (min === null) {
      hint = matches
        ? `${matches.toLocaleString("en-US")} posting${matches === 1 ? "" : "s"}, best fit first`
        : "No postings to show — all of them are hidden or unscored.";
    } else if (matches) {
      hint = `${matches.toLocaleString("en-US")} match${matches === 1 ? "" : "es"} at ${min}% fit or above`;
    } else {
      hint = `No matches at ${min}% fit or above`;
    }
  }

  return (
    <section className={"results" + (stale ? " stale" : "")} aria-busy={running || uploading}>
      <div className="results-head">
        <h2>
          Matches
          {running || uploading ? (
            <span className="updating">
              <span className="spinner" /> updating
            </span>
          ) : outdated ? (
            <span className="updating">outdated — run again</span>
          ) : null}
        </h2>
        <div className="inline">
          <label className="tiny-label" htmlFor="filterMin">
            min fit
          </label>
          <span className="fit-field">
            <input
              id="filterMin"
              type="number"
              disabled={locked}
              min="0"
              max="100"
              className="tiny"
              value={draft}
              placeholder="any"
              onChange={(event) => setDraft(event.target.value)}
              onBlur={(event) => commit(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") commit(event.currentTarget.value);
              }}
            />
            {draft.trim() !== "" && (
              <span className="tiny-unit" aria-hidden="true">
                %
              </span>
            )}
          </span>
          <button
            type="button"
            className="ghost"
            disabled={locked}
            onClick={() => void jobs.refetch()}
          >
            Refresh
          </button>
        </div>
      </div>

      <p className="note" id="resultsHint">
        {hint}
      </p>

      <div id="jobs">
        {jobs.data?.jobs.map((job) => (
          <JobCard key={job.id} job={job} />
        ))}
      </div>

      {min !== null && min > 0 && nearJobs.length > 0 && (
        <section className="near-misses">
          <h3>
            Near misses ({nearFloor}–{min - 1}% fit)
          </h3>
          <p className="note">Scored below your minimum. Lower it to consider them.</p>
          {nearJobs.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </section>
      )}

      <HiddenPanel />
      <LearningPanel />
    </section>
  );
}
