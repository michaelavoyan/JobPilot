import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client.ts";
import { useOnboardingStore } from "../state/onboarding.ts";
import { keys } from "../state/queries.ts";
import { DataDialog } from "./DataDialog.tsx";

export function Header({ settingsOn = true }: { settingsOn?: boolean }) {
  const state = useQuery({
    queryKey: keys.state,
    queryFn: api.getState,
    refetchInterval: 20_000,
  });

  const openOnboarding = useOnboardingStore((store) => store.open);
  const [showData, setShowData] = useState(false);
  const data = state.data;
  const file = data?.profile?.cvFile ?? "";
  const subtitle = !data
    ? "find your next role"
    : data.profile
      ? file
        ? `CV: ${file}`
        : "CV loaded"
      : "add your CV to begin";

  return (
    <header>
      <div className="brand">
        <span className="mark">JP</span>
        <div>
          <h1>JobPilot</h1>
          <p id="subtitle">{subtitle}</p>
        </div>
      </div>
      <div className="header-actions">
        <div className="pills" id="pills">
          {data && !data.llm.configured && (
            <span className="pill bad">
              <b>Scoring is off</b> — add an API key in Settings
            </span>
          )}
          {state.isError && (
            <span className="pill bad">Could not reach the server — is it running?</span>
          )}
        </div>
        <button type="button" className="ghost" onClick={() => setShowData(true)}>
          Data
        </button>
        <button type="button" className="ghost" onClick={openOnboarding}>
          Show welcome
        </button>
      </div>
      {showData && <DataDialog ownerMode={!settingsOn} onClose={() => setShowData(false)} />}
    </header>
  );
}
