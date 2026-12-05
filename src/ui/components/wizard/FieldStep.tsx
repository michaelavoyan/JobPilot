import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { keys } from "../../state/queries.ts";

/** The target is planned from the CV; there is nothing to choose here. */
export function FieldStep() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const plan = state.data?.plan;
  const error = state.data?.planError;

  return (
    <div className="step">
      <h2>What</h2>
      {plan ? (
        <>
          <p>
            <strong>{plan.field}</strong>
          </p>
          <p className="note">
            Tracks: {plan.tracks.map((track) => track.label).join(" · ")}
          </p>
          <details className="plan-exclusions">
            <summary>Field exclusions ({plan.exclusions.length})</summary>
            <p className="note">{plan.exclusions.join(" · ")}</p>
          </details>
        </>
      ) : (
        <p className="note">
          Add your CV; the search target and its tracks are derived from it.
        </p>
      )}
      {error && <p className="note bad">Last plan attempt: {error}</p>}
    </div>
  );
}
