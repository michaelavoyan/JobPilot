import { useIsMutating, useQuery } from "@tanstack/react-query";
import type { RunDone } from "../../shared/api.ts";
import { api } from "../api/client.ts";
import { useRunStream } from "../hooks/useRunStream.ts";
import { keys } from "../state/queries.ts";
import { useDebugStore } from "../state/debug.ts";
import { ProgressPanel } from "./ProgressPanel.tsx";
import { useRunStore } from "../state/run.ts";

/** The funnel, in one line: what was fetched, filtered, scored, skipped. */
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
    </>
  );
}
