import { useEffect, useState } from "react";
import { useIsMutating, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { useMarketChange } from "../../hooks/useProfileMutations.ts";
import { keys } from "../../state/queries.ts";

function label(code: string): string {
  if (code === "il") return "Israel";
  if (code === "us") return "United States (in progress)";
  return code.toUpperCase();
}

export function MarketStep() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const change = useMarketChange();
  const busy = useIsMutating({ mutationKey: ["profile"] }) > 0;

  const market = state.data?.market;
  const current = (market?.country ?? "").toLowerCase();
  const [value, setValue] = useState(current);
  useEffect(() => setValue(current), [current]);

  const note = change.isPending
    ? "Switching…"
    : change.isError
      ? (change.error as Error).message || "could not switch market"
      : market
        ? `${market.currency} · salaries per ${market.period}`
        : "";

  return (
    <div className="step">
      <h2>Where</h2>
      <select
        id="market"
        aria-label="Country"
        value={value}
        disabled={busy}
        onChange={(event) => {
          const next = event.target.value;
          setValue(next);
          change.mutate(next, { onError: () => setValue(current) });
        }}
      >
        {(state.data?.markets ?? []).map((code) => (
          <option key={code} value={code} disabled={code === "us"}>
            {label(code)}
          </option>
        ))}
      </select>
      <p id="marketStatus" className={"note" + (change.isError ? " bad" : "")}>
        {note}
      </p>
    </div>
  );
}
