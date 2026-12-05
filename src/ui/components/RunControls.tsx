import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { RunDone } from "../../shared/api.ts";
import { api } from "../api/client.ts";
import { useRunStream } from "../hooks/useRunStream.ts";
import { keys } from "../state/queries.ts";
import { useRunStore } from "../state/run.ts";

/** The funnel, in one line: what was fetched, filtered, scored, skipped. */
const REJECT_LABELS: Record<string, string> = {
  title_not_in_track: "Title not in a track",
  title_exclude: "Title excluded by the track",
  field_exclude: "Role from another field",
  seniority_trap: "Wrong seniority",
  location: "Outside the commute area",
  location_country: "Outside the market's country",
  remote_outside: "Remote, tied to another country",
  remote_region: "Remote, tied to another region",
  comp_below_floor: "Below the salary floor",
  clearance_required: "Clearance required",
};

export function rejectLabel(reason: string): string {
  const [kind, detail] = reason.split(":");
  const label = REJECT_LABELS[kind] ?? kind.replace(/_/g, " ");
  return detail ? `${label}: ${detail}` : label;
}

function describeRun(done: RunDone): string {
  if (done.code !== 0) return "Finished with errors — see runs/ for the log.";
  const summary = done.summary;
  if (!summary) return "Done. Your matches are on the right.";
  const parts: string[] = [];
  if (summary.collected) parts.push(`${summary.collected} collected`);
  if (summary.evaluated) parts.push(`${summary.evaluated} checked`);
  if (summary.eligible != null) parts.push(`${summary.eligible} passed the filters`);
  if (summary.scored != null) parts.push(`${summary.scored} scored`);
  return parts.length ? parts.join(" · ") : "Done. Your matches are on the right.";
}

const RUN_STEPS = [
  "Reading the directory and your CV plan",
  "Filtering titles, location and seniority",
  "Scoring each surviving posting with the AI model",
  "Ranking the matches and writing the digest",
];

function RunProgress({ running, label }: { running: boolean; label: string }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!running) return;
    setStep(0);
    const timer = setInterval(
      () => setStep((value) => Math.min(RUN_STEPS.length - 1, value + 1)),
      4_000,
    );
    return () => clearInterval(timer);
  }, [running]);

  if (!running) return null;

  return (
    <aside className="run-progress" role="complementary" aria-live="polite">
      <h3>
        <span className="spinner" /> AI is working
      </h3>
      <ol>
        {RUN_STEPS.map((text, index) => (
          <li key={text} className={index < step ? "done" : index === step ? "active" : ""}>
            {text}
          </li>
        ))}
      </ol>
      <p className="note">Working on: {label || "starting"}</p>
      <p className="note">Keep this tab open; the run stops when it closes.</p>
    </aside>
  );
}

export function SearchRun() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const rejects = state.data?.rejects ?? [];
  const samples = state.data?.rejectSamples ?? [];
  const [probe, setProbe] = useState("");
  const [verdicts, setVerdicts] = useState<
    { track: string; ok: boolean; reason: string | null }[] | null
  >(null);
  const dropped = rejects.reduce((total, row) => total + row.n, 0);
  const { run, status } = useRunStream();
  const label = useRunStore((store) => store.label);
  const kind = useRunStore((store) => store.kind);
  const running = status === "running";
  const hasProfile = Boolean(state.data?.profile);

  return (
    <>
      <button
        id="search"
        type="button"
        className="primary big"
        disabled={!hasProfile || running}
        onClick={() =>
          run("/api/run?action=run", "Collecting postings…", describeRun)
        }
      >
        {running ? (
          <>
            <span className="spinner" /> Searching…
          </>
        ) : (
          "Find jobs"
        )}
      </button>
      <p id="searchStatus" className={"note" + (kind ? " bad" : "")}>
        {label}
      </p>
      <RunProgress running={running} label={label} />
      {dropped > 0 && (
        <details className="rejects">
          <summary>{dropped} posting(s) dropped — why</summary>
          <ul>
            {rejects.slice(0, 8).map((row) => (
              <li key={row.reason}>
                <span>{rejectLabel(row.reason)}</span>
                <b>{row.n}</b>
              </li>
            ))}
          </ul>
          {samples.length > 0 && (
            <p className="reject-samples">Dropped titles: {samples.join(" · ")}</p>
          )}
          {(state.data?.activeTracks?.length ?? 0) > 0 && (
            <p className="reject-samples">
              Active tracks: {state.data?.activeTracks.join(" · ")}
            </p>
          )}
          {(state.data?.trackTerms?.length ?? 0) > 0 && (
            <p className="reject-samples">
              Terms:{" "}
              {state.data?.trackTerms
                .map((track) => `${track.key}=[${track.include.join(", ")}]`)
                .join(" · ")}
            </p>
          )}
          <form
            className="check-title"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!probe.trim()) return;
              const result = await api.checkTitle(probe.trim());
              setVerdicts(result.results);
            }}
          >
            <input
              aria-label="Check a title"
              placeholder="Check a title against the current filters"
              value={probe}
              onChange={(event) => setProbe(event.target.value)}
            />
            <button type="submit" className="ghost">
              Check
            </button>
          </form>
          {verdicts && (
            <p className="reject-samples">
              {verdicts
                .map((row) => `${row.track}: ${row.ok ? "PASS" : row.reason}`)
                .join(" · ")}
            </p>
          )}
        </details>
      )}
    </>
  );
}
