import { useEffect } from "react";
import { usePrivacyStore } from "../state/privacy.ts";

/**
 * What leaves the browser, in plain words. Shown from the CV step and the
 * footer; the owner-mode sentence appears only when this deployment pays.
 */
export function PrivacyDialog({
  ownerMode,
  onClose,
}: {
  ownerMode?: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="onboarding-backdrop" onClick={onClose}>
      <div
        className="onboarding privacy"
        role="dialog"
        aria-modal="true"
        aria-labelledby="privacy-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="privacy-title">Privacy notice</h2>
        <div className="onboarding-body">
          <p>
            Your CV, jobs, decisions and any key you enter stay in this browser.
            There is no account and no JobPilot database.
          </p>
          <p>
            Two things leave, and only when you ask for them: when you add a CV
            or score a job, that text is sent to the model provider so it can be
            read; when you look for companies, the query goes to the search
            provider. Nothing else is sent.
          </p>
          {ownerMode && (
            <p>
              This site supplies the keys through a proxy, so requests are billed
              to its owner. The proxy forwards them and stores neither your CV
              nor your results.
            </p>
          )}
          <p>
            Clearing site data deletes everything here. Export your data first if
            you want a backup.
          </p>
        </div>
        <div className="onboarding-actions">
          <span className="onboarding-progress" />
          <button type="button" className="primary" autoFocus onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function PrivacyGate({ ownerMode }: { ownerMode?: boolean }) {
  const show = usePrivacyStore((store) => store.show);
  const close = usePrivacyStore((store) => store.close);
  if (!show) return null;
  return <PrivacyDialog ownerMode={ownerMode} onClose={close} />;
}
