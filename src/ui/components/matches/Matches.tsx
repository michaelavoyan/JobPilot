import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { useFilterStore } from "../../state/filter.ts";
import { keys } from "../../state/queries.ts";
import { HiddenPanel } from "../hidden/HiddenPanel.tsx";
import { LearningPanel } from "../learning/LearningPanel.tsx";
import { JobCard } from "./JobCard.tsx";

/** 0 is a valid threshold, so a default must never swallow it. */
function normalise(raw: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) return 65;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function Matches() {
  const min = useFilterStore((state) => state.min);
  const setMin = useFilterStore((state) => state.setMin);
  const [draft, setDraft] = useState(String(min));
  useEffect(() => setDraft(String(min)), [min]);

  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const jobs = useQuery({
    queryKey: keys.jobs(min),
    queryFn: () => api.getJobs(min),
    placeholderData: (previous) => previous,
  });

  const commit = (raw: string) => {
    const next = normalise(raw);
    setDraft(String(next));
    setMin(next);
  };

  const boards = state.data?.boards ?? 0;
  let hint = "";
  if (jobs.isError) {
    // A dead server must not look like "no matches": say what happened.
    hint = "Could not reach the server. Is it still running?";
  } else if (jobs.data) {
    const matches = jobs.data.total;
    if (matches) {
      hint = `${matches.toLocaleString("en-US")} match${matches === 1 ? "" : "es"}`;
    } else if (boards === 0) {
      hint = "No companies yet — add a careers page URL above, then search again.";
    } else {
      hint = `No matches at ${min} or above`;
    }
  }

  return (
    <section className="results">
      <div className="results-head">
        <h2>Matches</h2>
        <div className="inline">
          <label className="tiny-label" htmlFor="filterMin">
            min score
          </label>
          <input
            id="filterMin"
            type="number"
            min="0"
            max="100"
            className="tiny"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={(event) => commit(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") commit(event.currentTarget.value);
            }}
          />
          <button type="button" className="ghost" onClick={() => void jobs.refetch()}>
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
