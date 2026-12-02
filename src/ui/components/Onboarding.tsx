import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client.ts";
import { alreadyOnboarded, markOnboarded } from "../onboarding.ts";
import { useOnboardingStore } from "../state/onboarding.ts";
import { keys } from "../state/queries.ts";

/**
 * The setup step differs by key mode: owner-mode visitors cannot open Settings
 * because it is not rendered, and have no key to add.
 */
function steps(settingsOn: boolean) {
  return [
    {
      title: "A short list, not a job board",
      body: (
        <>
          <p><strong>A cutting-edge AI engine</strong> reads your CV, checks the public careers pages of companies you choose, and drops the wrong level, place and field.</p>
          <p>The postings that survive are scored against your background, with a reason you can read. You decide what to apply to.</p>
        </>
      ),
    },
    settingsOn
      ? {
          title: "Set up in a few minutes",
          body: (
            <ol>
              <li>Open <strong>Settings</strong> and add your AI key. A search key is optional, and finds more companies.</li>
              <li>Drop your CV as PDF, Word or Markdown.</li>
              <li>Choose your country, and add career pages if you know them.</li>
              <li>Press <strong>Find jobs</strong>. Mark each result Applied or Skip.</li>
            </ol>
          ),
        }
      : {
          title: "Set up in a few minutes",
          body: (
            <>
              <p>This site already supplies the AI and search keys. There is nothing to configure.</p>
              <ol>
                <li>Drop your CV as PDF, Word or Markdown.</li>
                <li>Choose your country, and add career pages if you know them.</li>
                <li>Press <strong>Find jobs</strong>. Mark each result Applied or Skip.</li>
              </ol>
            </>
          ),
        },
    {
      title: "Everything stays in this browser",
      body: settingsOn ? (
        <>
          <p>Your CV, jobs, decisions and keys are stored locally. There is no account and no JobPilot server.</p>
          <p>Clearing site data deletes them, so use <strong>Export data</strong> in Settings for a backup. Your CV and job text go only to the model provider that reads them.</p>
        </>
      ) : (
        <>
          <p>Your CV, jobs and decisions are stored locally. There is no account and no JobPilot database.</p>
          <p>Clearing site data deletes them for good. Your CV and job text go only to the model provider that reads them; this site supplies the keys and pays for the requests.</p>
        </>
      ),
    },
  ];
}

export function Onboarding({
  onDone,
  settingsOn = true,
}: {
  onDone: () => void;
  settingsOn?: boolean;
}) {
  const stepsForMode = steps(settingsOn);
  const [index, setIndex] = useState(0);
  const step = stepsForMode[index];
  const last = index === stepsForMode.length - 1;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDone();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);

  return (
    <div className="onboarding-backdrop">
      <div
        className="onboarding"
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
      >
        <h2 id="onboarding-title">{step.title}</h2>
        <div className="onboarding-body">{step.body}</div>
        <div className="onboarding-actions">
          <span className="onboarding-progress">
            {index + 1} of {stepsForMode.length}
          </span>
          <div className="inline">
            {!last && (
              <button type="button" className="ghost" onClick={onDone}>
                Skip
              </button>
            )}
            {index > 0 && (
              <button
                type="button"
                className="ghost"
                onClick={() => setIndex((value) => value - 1)}
              >
                Back
              </button>
            )}
            <button
              type="button"
              className="primary"
              autoFocus
              onClick={() => (last ? onDone() : setIndex((value) => value + 1))}
            >
              {last ? "Start using JobPilot" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Shows once per browser, whether or not an installation already has data. */
export function OnboardingGate({ settingsOn = true }: { settingsOn?: boolean }) {
  const state = useQuery({ queryKey: keys.state, queryFn: api.getState });
  const replay = useOnboardingStore((store) => store.show);
  const close = useOnboardingStore((store) => store.close);
  const [done, setDone] = useState(alreadyOnboarded);

  // Wait for the backend before deciding, so a loaded installation does not
  // flash the dialog while the first request is in flight.
  if (!state.data) return null;
  if (done && !replay) return null;
  return (
    <Onboarding
      settingsOn={settingsOn}
      onDone={() => {
        markOnboarded();
        setDone(true);
        close();
      }}
    />
  );
}
