import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { useBusy } from "../../hooks/useBusy.ts";
import { useInterestsSave } from "../../hooks/useProfileMutations.ts";
import { keys } from "../../state/queries.ts";

const MAX_INTERESTS = 8;
const MAX_LENGTH = 60;

/** A comma-separated phrase becomes several tags: "a, b, c" -> three entries. */
function split(raw: string): string[] {
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function merge(current: string[], parts: string[]): string[] {
  const next = [...current];
  for (const part of parts) {
    if (next.length >= MAX_INTERESTS) break;
    if (next.some((item) => item.toLowerCase() === part.toLowerCase())) continue;
    next.push(part.slice(0, MAX_LENGTH));
  }
  return next;
}

export function InterestsStep() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const save = useInterestsSave();
  const busy = useBusy();
  const [items, setItems] = useState<string[]>(state.data?.interests ?? []);
  const [draft, setDraft] = useState("");

  const fromServer = state.data?.interests;
  useEffect(() => {
    if (fromServer) setItems(fromServer);
  }, [fromServer]);

  const persist = (next: string[]) => {
    const previous = items;
    setItems(next);
    save.mutate(next, { onError: () => setItems(previous) });
  };

  const commit = (parts: string[]) => {
    if (!parts.length) return;
    const next = merge(items, parts);
    if (next.length !== items.length) persist(next);
  };

  return (
    <div className="step">
      <h2>
        Also open to <span className="opt">optional</span>
      </h2>
      <div id="tokenField" className="tokenfield">
        {items.map((item) => (
          <span className="tag" key={item}>
            {item}
            <button
              type="button"
              title="Remove"
              disabled={busy}
              onClick={() => persist(items.filter((entry) => entry !== item))}
            >
              ×
            </button>
          </span>
        ))}
        <input
          id="interestInput"
          type="text"
          disabled={busy}
          placeholder="e.g. platform engineering, developer tooling"
          value={draft}
          onChange={(event) => {
            const value = event.target.value;
            const comma = value.lastIndexOf(",");
            if (comma === -1) {
              setDraft(value);
              return;
            }
            // Committing on the comma makes it feel like an address field: the
            // text becomes a chip the moment it is unambiguous.
            setDraft(value.slice(comma + 1).trim());
            commit(split(value.slice(0, comma)));
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit(split(draft));
              setDraft("");
            }
            if (event.key === "Backspace" && !draft && items.length) {
              persist(items.slice(0, -1));
            }
          }}
          onBlur={() => {
            if (draft.trim()) {
              commit(split(draft));
              setDraft("");
            }
          }}
        />
      </div>
      {save.isError && (
        <p className="note bad">{(save.error as Error).message || "could not save interests"}</p>
      )}
    </div>
  );
}
