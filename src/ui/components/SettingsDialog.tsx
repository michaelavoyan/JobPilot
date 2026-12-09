import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client.ts";
import { useRunStream } from "../hooks/useRunStream.ts";
import { keys } from "../state/queries.ts";
import { describeDiscovery } from "./RunControls.tsx";
import { useOnboardingStore } from "../state/onboarding.ts";
import { usePrivacyStore } from "../state/privacy.ts";
import { useThemeStore, type Theme } from "../theme.ts";
import { ResetDialog } from "./ResetDialog.tsx";
import { SettingsFields } from "./SettingsPanel.tsx";

/**
 * One settings surface for both key modes: the keys when this build has them,
 * the data in either case, and the tour. Owner mode explains that the site
 * supplies the keys instead of hiding the section.
 */
export function SettingsDialog({
  onClose,
  ownerMode,
}: {
  onClose: () => void;
  ownerMode?: boolean;
}) {
  const importInput = useRef<HTMLInputElement>(null);
  const openPrivacy = usePrivacyStore((store) => store.open);
  const openWelcome = useOnboardingStore((store) => store.open);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const { run, status } = useRunStream();
  const searching = status === "running";
  const canDiscover = Boolean(state.data?.discovery.configured);
  const theme = useThemeStore((store) => store.theme);
  const setTheme = useThemeStore((store) => store.set);

  const exportData = async () => {
    setBusy("export");
    setError(null);
    try {
      const blob = await api.exportData();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "jobpilot-backup.zip";
      link.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setError((reason as Error).message || "could not export");
    } finally {
      setBusy(null);
    }
  };

  const importFile = async (file: File) => {
    if (!window.confirm("Replace all local JobPilot data with this export?")) return;
    setBusy("import");
    setError(null);
    try {
      await api.importData(file);
      window.location.reload();
    } catch (reason) {
      setError((reason as Error).message || "could not import that file");
      setBusy(null);
    }
  };

  return (
    <div className="onboarding-backdrop" onClick={onClose}>
      <div
        className="onboarding settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="settings-title">Settings</h2>
        <div className="onboarding-body">
          {!ownerMode && (
            <>
              <h3>Model and search</h3>
              <SettingsFields />
            </>
          )}

          <h3>Companies</h3>
          <p className="note">
            The directory is the employers JobPilot reads
            {state.data ? `: ${state.data.boards} compan${state.data.boards === 1 ? "y" : "ies"} across ${state.data.platforms} platform${state.data.platforms === 1 ? "" : "s"}` : ""}
            . A full sweep searches every city in the market — hundreds of
            queries against your search key — and keeps the companies whose
            boards carry roles in your tracks.
          </p>
          <div className="data-actions">
            <button
              type="button"
              className="ghost"
              disabled={searching || !canDiscover}
              onClick={() => {
                onClose();
                run(
                  "/api/run?action=discover-web&bands=1-20,21-100",
                  "Looking for companies…",
                  describeDiscovery,
                );
              }}
            >
              {searching ? "Searching…" : "Find more companies"}
            </button>
          </div>
          {!canDiscover && <p className="note">No search key is configured.</p>}

          <h3>Appearance</h3>
          <div className="theme-choices" role="radiogroup" aria-label="Appearance">
            {(
              [
                ["system", "System"],
                ["light", "Light"],
                ["dark", "Dark"],
              ] as [Theme, string][]
            ).map(([value, label]) => (
              <label key={value} className="theme-choice">
                <input
                  type="radio"
                  name="appearance"
                  value={value}
                  checked={theme === value}
                  onChange={() => setTheme(value)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <h3>Your data</h3>
          <p className="note">
            Everything JobPilot knows lives in this browser. A copy is the only
            backup; starting over deletes the rest.
          </p>
          {error && <p className="bad">{error}</p>}
          <div className="data-actions">
            <button
              type="button"
              className="ghost"
              disabled={busy !== null}
              onClick={() => void exportData()}
            >
              {busy === "export" ? "Exporting…" : "Export data"}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={busy !== null}
              onClick={() => importInput.current?.click()}
            >
              {busy === "import" ? "Importing…" : "Import data"}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={busy !== null}
              onClick={() => setResetting(true)}
            >
              Clear data
            </button>
          </div>
          <input
            ref={importInput}
            type="file"
            accept=".zip,application/zip"
            aria-label="Import data file"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void importFile(file);
            }}
          />

          <h3>About</h3>
          <div className="data-actions">
            <button type="button" className="ghost" onClick={openPrivacy}>
              Privacy notice
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => {
                onClose();
                openWelcome();
              }}
            >
              Show welcome
            </button>
          </div>
        </div>
        <div className="onboarding-actions">
          <span className="onboarding-progress" />
          <button type="button" className="primary" autoFocus onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      {resetting && <ResetDialog onClose={() => setResetting(false)} />}
    </div>
  );
}
