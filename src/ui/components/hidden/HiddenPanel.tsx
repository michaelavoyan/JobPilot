import { useState } from "react";
import { useDecisions, useRestoreAll } from "../../hooks/useDecisions.ts";
import { HiddenRow } from "./HiddenRow.tsx";

/** Every posting the user has labelled, with a way back. */
export function HiddenPanel() {
  const decisions = useDecisions();
  const restoreAll = useRestoreAll();
  const [query, setQuery] = useState("");

  const hidden = decisions.data?.decisions ?? [];
  // A convenience, not a feature to fail on: no data, no panel.
  if (!hidden.length) return null;

  const needle = query.trim().toLowerCase();
  const shown = hidden.filter(
    (entry) =>
      !needle ||
      `${entry.company ?? ""} ${entry.title ?? ""} ${entry.label ?? ""}`
        .toLowerCase()
        .includes(needle),
  );

  const onRestoreAll = () => {
    const count = hidden.length;
    const agreed = window.confirm(
      `Restore all ${count} hidden posting${count === 1 ? "" : "s"}? ` +
        "This clears their Applied and Skipped labels.",
    );
    if (!agreed) return;
    restoreAll.mutate(count);
  };

  return (
    <details className="hidden-jobs" id="hiddenBox">
      <summary id="hiddenSummary">{hidden.length} hidden</summary>
      <div className="hidden-tools">
        <input
          id="hiddenSearch"
          type="search"
          placeholder="Search company or title"
          aria-label="Search hidden jobs"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="button" className="ghost" onClick={onRestoreAll}>
          Restore all
        </button>
      </div>
      <div id="hiddenList">
        {shown.map((entry) => (
          <HiddenRow key={entry.jobId} entry={entry} />
        ))}
        {!shown.length && (
          <div className="hidden-empty">
            {needle ? "No hidden job matches that search." : "Nothing hidden."}
          </div>
        )}
      </div>
    </details>
  );
}
