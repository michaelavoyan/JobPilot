import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { useFieldChange } from "../../hooks/useProfileMutations.ts";
import { keys } from "../../state/queries.ts";

export function FieldStep() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const change = useFieldChange();

  const options = state.data?.fields ?? [];
  const current = state.data?.profile?.field ?? options[0]?.id ?? "";
  const [value, setValue] = useState(current);
  useEffect(() => setValue(current), [current]);

  return (
    <div className="step">
      <h2>What</h2>
      <select
        id="field"
        aria-label="Field"
        value={value}
        disabled={options.length <= 1}
        onChange={(event) => {
          const next = event.target.value;
          setValue(next);
          change.mutate(next, { onError: () => setValue(current) });
        }}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
      <p className="note">
        Sets which titles are out of scope and what the scorer optimises for.
      </p>
      {change.isError && (
        <p className="note bad">{(change.error as Error).message || "could not save the field"}</p>
      )}
    </div>
  );
}
