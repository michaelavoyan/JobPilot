import { useState } from "react";
import { api } from "../api/client.ts";

/**
 * A destructive action needs its own dialog: "clear" must not be one stray
 * click in the footer, and the text must say what will be gone.
 */
export function ResetDialog({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clear = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.reset();
      // The page holds the old database in memory; only a reload is honest.
      window.location.reload();
    } catch (reason) {
      setError((reason as Error).message || "could not clear this browser");
      setBusy(false);
    }
  };

  return (
    <div className="onboarding-backdrop" onClick={onClose}>
      <div
        className="onboarding reset"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="reset-title">Clear all data</h2>
        <div className="onboarding-body">
          <p>
            This deletes everything this browser holds for JobPilot: the CV, the
            job history, scores, decisions and notes, the keys, and every
            setting.
          </p>
          <p>
            <strong>It cannot be undone.</strong> Export first from Settings if
            you want a copy.
          </p>
          {error && <p className="bad">{error}</p>}
        </div>
        <div className="onboarding-actions">
          <span className="onboarding-progress" />
          <div className="inline">
            <button type="button" className="ghost" autoFocus onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="danger" disabled={busy} onClick={() => void clear()}>
              {busy ? "Clearing…" : "Clear everything"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
