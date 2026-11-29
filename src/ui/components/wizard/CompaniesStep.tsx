import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { useDiscoverCompany } from "../../hooks/useProfileMutations.ts";
import { keys } from "../../state/queries.ts";

export function CompaniesStep() {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const discover = useDiscoverCompany();
  const [url, setUrl] = useState("");

  const boards = state.data?.boards ?? 0;
  const pending = discover.isPending;

  const add = () => {
    const value = url.trim();
    if (!value || pending) return;
    discover.mutate(value, { onSuccess: () => setUrl("") });
  };

  const note = pending
    ? "Checking that board…"
    : discover.isError
      ? (discover.error as Error).message || "could not add that URL"
      : boards > 0
        ? `${boards} companies`
        : "No companies yet. Add a careers page URL, or the search will only read the global remote feed.";

  return (
    <div className="step">
      <h2>Companies</h2>
      <div className="inline">
        <input
          id="companyUrl"
          type="text"
          placeholder="https://jobs.lever.co/acme"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") add();
          }}
        />
        <button
          type="button"
          id="addCompany"
          className="ghost"
          disabled={!url.trim() || pending}
          onClick={add}
        >
          Add
        </button>
      </div>
      <p id="companiesNote" className={"note" + (!pending && !discover.isError && boards === 0 ? " warn" : "")}>
        {note}
      </p>
      {/* Bulk discovery streams a run; it arrives with the run stream in R5. */}
    </div>
  );
}
