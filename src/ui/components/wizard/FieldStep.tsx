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
  const currentAlso = state.data?.profile?.alsoFields ?? [];
  const [value, setValue] = useState(current);
  const [also, setAlso] = useState<string[]>(currentAlso);

  useEffect(() => setValue(current), [current]);
  const alsoKey = currentAlso.join(",");
  useEffect(() => setAlso(currentAlso), [alsoKey]);

  const save = (nextField: string, nextAlso: string[]) => {
    const previous = { field: value, also };
    setValue(nextField);
    setAlso(nextAlso);
    change.mutate(
      { field: nextField, also: nextAlso },
      {
        onError: () => {
          setValue(previous.field);
          setAlso(previous.also);
        },
      },
    );
  };

  const others = options.filter((option) => option.id !== value);
  const atLimit = also.length >= 2;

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
          // A field that becomes primary cannot stay adjacent.
          save(next, also.filter((id) => id !== next));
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
      {others.length > 0 && (
        <fieldset className="also-fields">
          <legend className="tiny-label">Also open to these fields</legend>
          {others.map((option) => {
            const checked = also.includes(option.id);
            return (
              <label key={option.id}>
                <input
                  type="checkbox"
                  checked={checked}
                  aria-label={option.label}
                  disabled={change.isPending || (!checked && atLimit)}
                  onChange={() =>
                    save(
                      value,
                      checked ? also.filter((id) => id !== option.id) : [...also, option.id],
                    )
                  }
                />
                {option.label}
              </label>
            );
          })}
        </fieldset>
      )}
      {change.isError && (
        <p className="note bad">
          {(change.error as Error).message || "could not save the field"}
        </p>
      )}
    </div>
  );
}
