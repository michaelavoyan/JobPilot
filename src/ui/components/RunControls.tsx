import { useState } from "react";
import { useIsMutating, useQuery } from "@tanstack/react-query";
import type { RunDone } from "../../shared/api.ts";
import { api } from "../api/client.ts";
import { useRunStream } from "../hooks/useRunStream.ts";
import { keys } from "../state/queries.ts";
import { useDebugStore } from "../state/debug.ts";
import { ProgressPanel } from "./ProgressPanel.tsx";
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

/** A discovery sweep reports companies, not postings. */
export function describeDiscovery(done: RunDone): string {
  if (done.error === "cancelled") return "Stopped.";
  if (done.code !== 0) return "Discovery failed — see the log.";
  const summary = done.summary;
  const added = summary?.added ?? 0;
  const roles = summary?.matchedRoles ?? 0;
  const companies = `${added.toLocaleString("en-US")} new compan${added === 1 ? "y" : "ies"}`;
  return roles ? `${companies} · ${roles.toLocaleString("en-US")} roles in your field` : companies;
}

/** Runs are minutes long; say how many. */
function took(seconds?: number | null): string {
  if (!seconds || seconds < 1) return "";
  const total = Math.round(seconds);
  return total >= 60 ? `${Math.floor(total / 60)}m ${total % 60}s` : `${total}s`;
}

export function describeRun(done: RunDone, debug: boolean): string {
  if (done.error === "cancelled") return "Stopped — results may be partial.";
  if (done.code !== 0) {
    // The reason, not a pointer to a log a visitor cannot open.
    const reason = (done.error ?? "").trim().replace(/^run failed:\s*/i, "");
    return reason ? `The run failed: ${reason.slice(0, 160)}` : "The run failed — try again.";
  }
  const summary = done.summary;
  if (!debug) {
    const seconds = took(summary?.seconds);
    const read =
      summary?.sources && summary.collected
        ? ` ${summary.collected.toLocaleString("en-US")} postings read from ${summary.sources} sources.`
        : "";
    return `Done.${read || " Your matches are on the right."}${seconds ? ` Took ${seconds}.` : ""}`;
  }
  if (!summary) return "Done. Your matches are on the right.";
  const parts: string[] = [];
  if (summary.collected) parts.push(`${summary.collected} collected`);
  if (summary.evaluated) parts.push(`${summary.evaluated} checked`);
  if (summary.eligible != null) parts.push(`${summary.eligible} passed the filters`);
  if (summary.scored != null) parts.push(`${summary.scored} scored`);
  const seconds = took(summary.seconds);
  const sources = summary.sources ? ` · ${summary.sources} source${summary.sources === 1 ? "" : "s"}` : "";
  if (!parts.length) return "Done. Your matches are on the right.";
  return parts.join(" · ") + sources + (seconds ? ` · took ${seconds}` : "");
}

const RUN_STEPS = [
  "Reading the company pages and your target",
  "Narrowing the postings",
  "Comparing each posting with your CV",
  "Ranking the best fits",
];

export function SearchRun() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const rejects = state.data?.rejects ?? [];
  const samples = state.data?.rejectSamples ?? [];
  const [probe, setProbe] = useState("");
  const [verdicts, setVerdicts] = useState<
    { track: string; ok: boolean; reason: string | null }[] | null
  >(null);
  const dropped = rejects.reduce((total, row) => total + row.n, 0);
  const { run, status, cancel } = useRunStream();
  const label = useRunStore((store) => store.label);
  const kind = useRunStore((store) => store.kind);
  const running = status === "running";
  const hasProfile = Boolean(state.data?.profile);
  const debug = useDebugStore((store) => store.debug);
  // A CV upload rewrites the profile and the plan; a run started mid-way would
  // score against the half-written one.
  const uploading = useIsMutating({ mutationKey: ["profile"] }) > 0;
  // Counters are diagnostics: a visitor sees that work is happening, not how much.
  const shown = debug || !running ? label : "Working…";

  return (
    <>
      <button
        id="search"
        type="button"
        className="primary big"
        disabled={!hasProfile || running || uploading}
        onClick={() =>
          run("/api/run?action=run", "Collecting postings…", (done) =>
            describeRun(done, debug),
          )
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
        {shown}
      </p>
      <ProgressPanel
        open={running}
        title="AI is working"
        steps={RUN_STEPS}
        note={debug ? label || "starting" : ""}
        foot="Keep this tab open; the run stops when it closes."
        onStop={cancel}
      />
      {debug && dropped > 0 && (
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
