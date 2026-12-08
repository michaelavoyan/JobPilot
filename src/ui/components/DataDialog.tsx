import { useRef, useState } from "react";
import { api } from "../api/client.ts";
import { usePrivacyStore } from "../state/privacy.ts";
import { ResetDialog } from "./ResetDialog.tsx";

/**
 * The one place for the data itself: a copy out, a copy in, and starting over.
 * It lives in the header because the footer is below the fold on a long list,
 * and because owner mode hides Settings, where export used to be.
 */
export function DataDialog({
  onClose,
  ownerMode,
}: {
  onClose: () => void;
  ownerMode?: boolean;
}) {
  const importInput = useRef<HTMLInputElement>(null);
  const openPrivacy = usePrivacyStore((store) => store.open);
  const [busy, setBusy] = useState<"export" | "import" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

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
        className="onboarding data"
        role="dialog"
        aria-modal="true"
        aria-labelledby="data-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="data-title">Your data</h2>
        <div className="onboarding-body">
          <p>
            Everything JobPilot knows lives in this browser. A copy is the only
            backup; starting over deletes the rest.
          </p>
          {ownerMode && (
            <p className="note">
              This deployment supplies the model and search keys; there is no
              Settings section to configure them.
            </p>
          )}
          {error && <p className="bad">{error}</p>}
          <div className="data-actions">
            <button type="button" className="ghost" disabled={busy !== null} onClick={() => void exportData()}>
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
            <button type="button" className="ghost" disabled={busy !== null} onClick={() => setResetting(true)}>
              Clear data
            </button>
            <button type="button" className="ghost" onClick={openPrivacy}>
              Privacy notice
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
        </div>
        <div className="onboarding-actions">
          <span className="onboarding-progress" />
          <button type="button" className="primary" autoFocus onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      {resetting && (
        <ResetDialog
          onClose={() => {
            setResetting(false);
          }}
        />
      )}
    </div>
  );
}
