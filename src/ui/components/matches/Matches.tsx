import { useEffect, useState } from "react";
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
/** The view survives a refresh: band and search live in the address. */
function fromUrl(): { band: number; q: string; remote: boolean; sort: "fit" | "newest" } {
  const params = new URLSearchParams(window.location.search);
  const band = Number(params.get("min") ?? 1);
  return {
    band: Number.isFinite(band) && band > 1 ? Math.min(100, band) : 1,
    q: (params.get("q") ?? "").slice(0, 80),
    remote: params.get("remote") === "1",
    sort: params.get("sort") === "newest" ? "newest" : "fit",
  };
}

export function Matches() {
  // A run replaces these cards when it finishes; until then they are the
  // previous answer, so they stay readable but clearly not current.
  const running = useRunStore((state) => state.status === "running");
  const uploading = useIsMutating({ mutationKey: ["profile"] }) > 0;
  const outdated = useResultsStore((state) => state.outdated);
  const stale = running || uploading || outdated;
  const locked = running || uploading;

  const initial = fromUrl();
  const [band, setBand] = useState(initial.band);
  const [query, setQuery] = useState(initial.q);
  const [draft, setDraft] = useState(initial.q);
  const [remote, setRemote] = useState(initial.remote);
  const [sort, setSort] = useState<"fit" | "newest">(initial.sort);

  // Typing narrows the list after a pause; the address keeps the view.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(draft.trim()), 300);
    return () => clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (band > 1) params.set("min", String(band));
    else params.delete("min");
    if (query) params.set("q", query);
    else params.delete("q");
    if (remote) params.set("remote", "1");
    else params.delete("remote");
    if (sort === "newest") params.set("sort", "newest");
    else params.delete("sort");
    const next = params.toString();
    window.history.replaceState(null, "", next ? `?${next}` : window.location.pathname);
  }, [band, query, remote, sort]);

  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const jobs = useQuery({
    queryKey: keys.jobs(band, query, remote, sort),
    queryFn: () => api.getJobs({ min: band, q: query, remote, sort }),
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
      const parts = [`${shown.toLocaleString("en-US")} posting${shown === 1 ? "" : "s"}`];
      if (query) parts.push(`for “${query}”`);
      if (band > 1) parts.push(`at ${band}% or above`);
      if (remote) parts.push("remote");
      hint = parts.length === 1 ? `${parts[0]}, best fit first` : parts.join(" ");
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

      <div className="refine">
        <input
          type="search"
          aria-label="Search jobs"
          placeholder="Search title or company"
          value={draft}
          disabled={locked}
          onChange={(event) => setDraft(event.target.value)}
        />
        <span className="fit-field">
          <label className="tiny-label" htmlFor="minFit">
            min fit
          </label>
          <input
            id="minFit"
            type="number"
            min="0"
            max="100"
            className="tiny"
            placeholder="%"
            value={band > 1 ? String(band) : ""}
            disabled={locked}
            onChange={(event) => {
              const next = Number(event.target.value);
              setBand(
                event.target.value.trim() === "" || !Number.isFinite(next)
                  ? 1
                  : Math.min(100, Math.max(1, Math.round(next))),
              );
            }}
          />
        </span>
        <div className="chips" role="group" aria-label="Options">
          <button
            type="button"
            className={"ghost" + (remote ? " active" : "")}
            aria-pressed={remote}
            disabled={locked}
            onClick={() => setRemote((value) => !value)}
          >
            Remote only
          </button>
          <button
            type="button"
            className={"ghost" + (sort === "newest" ? " active" : "")}
            aria-pressed={sort === "newest"}
            disabled={locked}
            onClick={() => setSort((value) => (value === "fit" ? "newest" : "fit"))}
          >
            {sort === "newest" ? "Newest" : "Best fit"}
          </button>
        </div>
      </div>

      <p className="note" id="resultsHint">
        {hint}
      </p>

      <div id="jobs">
        {jobs.data?.jobs.map((job) => (
          <JobCard key={job.id} job={job} query={query} />
        ))}
      </div>

      <HiddenPanel />
      <LearningPanel />
    </section>
  );
}
