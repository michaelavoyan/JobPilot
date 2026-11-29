import { useEffect, useState } from "react";
import type { Decision, Stage } from "../../../shared/api.ts";
import { useChangeStage, useRestoreDecision } from "../../hooks/useDecisions.ts";

const STAGES: Stage[] = [
  "shortlisted",
  "applied",
  "screening",
  "interview",
  "offer",
  "rejected",
  "skipped",
];

export function HiddenRow({ entry }: { entry: Decision }) {
  const changeStage = useChangeStage();
  const restore = useRestoreDecision();
  // Bound locally so the choice shows immediately; the server's data still wins
  // when it comes back.
  const [stage, setStage] = useState<Stage>(entry.label);

  useEffect(() => setStage(entry.label), [entry.label]);

  return (
    <div className="hidden-row">
      {/* A decision is a stage, not a boolean: the funnel is only real if the
          stage can move after the first click. */}
      <select
        className="hidden-stage-select"
        aria-label="Stage for this posting"
        value={stage}
        onChange={(event) => {
          const next = event.target.value as Stage;
          setStage(next);
          void changeStage.mutateAsync({ jobId: entry.jobId, label: next }).catch(() => {
            setStage(entry.label);
          });
        }}
      >
        {STAGES.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>

      <span className="hidden-title">
        {entry.company || "—"} — {entry.title || entry.jobId}
      </span>

      <button
        type="button"
        className="ghost"
        title="Returns it to the list and clears Applied/Skipped"
        onClick={() => restore.mutate(entry.jobId)}
      >
        Restore
      </button>
    </div>
  );
}
