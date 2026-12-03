import { useQuery } from "@tanstack/react-query";
import type { RunDone, SearchFailure } from "../../shared/api.ts";
import { api } from "../api/client.ts";
import { useRunStream } from "../hooks/useRunStream.ts";
import { keys } from "../state/queries.ts";
import { useRunStore } from "../state/run.ts";

/** The funnel, in one line: what was fetched, filtered, scored, skipped. */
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

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

const FAILURE_COPY: Record<SearchFailure, string> = {
  key: "Discovery stopped — the search key was rejected. Check it in .env.",
  "rate-limit": "Discovery stopped — the search provider is rate limiting. Try again later.",
  network: "Discovery stopped — the search provider did not answer. Try again.",
  other: "Discovery stopped — the search did not finish. Try again.",
};

function describeDiscovery(done: RunDone): string {
  if (done.code !== 0) {
    const reason = done.summary?.failure;
    return reason
      ? FAILURE_COPY[reason]
      : "Discovery stopped — the search did not finish. Try again.";
  }

  const added = done.summary?.added ?? null;
  const found = done.summary?.found ?? null;
  const roles = done.summary?.matchedRoles ?? null;
  const inField = roles && roles > 0 ? `, ${plural(roles, "role", "roles")} in your field` : "";

  // What matters is whether the directory grew; re-finding known boards is not
  // an update the user can see.
  if (added === 0) {
    return found && found > 0
      ? `${plural(found, "company", "companies")} found${inField}, already in your directory.`
      : "No new companies found.";
  }
  if (typeof added === "number" && added > 0) {
    return `${plural(added, "company", "companies")} added${inField}.`;
  }
  if (found === 0) return "No new companies found.";
  return "Companies updated.";
}

export function SearchRun() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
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
    </>
  );
}

/** Bulk discovery needs a search provider; the single-URL path never does. */
export function DiscoverRun() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const { run, status } = useRunStream();

  if (!state.data?.discovery.configured) return null;

  return (
    <button
      id="findCompanies"
      type="button"
      className="ghost"
      disabled={status === "running"}
      onClick={() =>
        run(
          "/api/run?action=discover-web&bands=1-20,21-100,101-500",
          "Looking for companies…",
          describeDiscovery,
        )
      }
    >
      Find more companies
    </button>
  );
}
