import { useIsMutating, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { keys } from "../../state/queries.ts";
import { useResultsStore } from "../../state/results.ts";
import { useRunStore } from "../../state/run.ts";
import { HiddenPanel } from "../hidden/HiddenPanel.tsx";
import { LearningPanel } from "../learning/LearningPanel.tsx";
import { JobCard } from "./JobCard.tsx";

/**
 * Every posting the model judged above zero, best fit first. There is no
 * manual floor: a score of 0 means "not for this candidate" and never appears.
 */
export function Matches() {
  // A run replaces these cards when it finishes; until then they are the
  // previous answer, so they stay readable but clearly not current.
  const running = useRunStore((state) => state.status === "running");
  const uploading = useIsMutating({ mutationKey: ["profile"] }) > 0;
  const outdated = useResultsStore((state) => state.outdated);
  const stale = running || uploading || outdated;
  const locked = running || uploading;

  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const jobs = useQuery({
    queryKey: keys.jobs(),
    queryFn: () => api.getJobs(),
    placeholderData: (previous) => previous,
  });

  // The directory is not what the reader sees: a board may be retired while its
  // postings remain. Count what was collected, not how many feeds are enabled.
  const collected = state.data?.stats.jobs ?? 0;
  let hint = "";
  if (jobs.isError) {
    // A dead server must not look like "no matches": say what happened.
    hint = "Could not reach the server. Is it still running?";
  } else if (jobs.data) {
    const shown = jobs.data.total;
    if (collected === 0) {
      hint = "Nothing collected yet — press Find jobs to read the directory.";
    } else if (shown) {
      hint = `${shown.toLocaleString("en-US")} posting${shown === 1 ? "" : "s"}, best fit first`;
    } else {
      hint = "No posting scored above zero — press Find jobs to try again.";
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

      <HiddenPanel />
      <LearningPanel />
    </section>
  );
}
