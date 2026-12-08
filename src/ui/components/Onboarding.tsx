import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client.ts";
import { alreadyOnboarded, markOnboarded } from "../onboarding.ts";
import { useOnboardingStore } from "../state/onboarding.ts";
import { keys } from "../state/queries.ts";

/**
 * The setup step differs by key mode: per-user builds hold the keys in Settings,
 * owner-mode deployments supply them and have nothing to configure.
 */
function steps(settingsOn: boolean) {
  return [
    {
      title: "An AI search that learns you",
      body: (
        <>
          <p><strong>The model makes every decision.</strong> It reads your CV and plans the search — the field, the tracks, the roles from another function, the companies and the queries. There is no keyword list to tune and no filter to set.</p>
          <p>It reads companies' own career pages, scores every posting against your background and says why. Everything is listed best fit first; set a floor when you want a shorter list. Mark a job Applied or Skip and the next run is scored against your own decisions: <strong>it improves as you use it.</strong></p>
        </>
      ),
    },
    settingsOn
      ? {
          title: "Set up in a few minutes",
          body: (
            <ol>
              <li>Open <strong>Settings</strong> (top right) and add your AI key. A search key is optional, and finds more companies.</li>
              <li>Drop your CV as PDF, Word or Markdown.</li>
              <li>Choose your country.</li>
              <li>Press <strong>Find jobs</strong>. Mark each result Applied or Skip.</li>
            </ol>
          ),
        }
      : {
          title: "Set up in a few minutes",
          body: (
            <>
              <p>This site already supplies the AI and search keys. There is nothing to configure; <strong>Settings</strong> holds appearance and your data.</p>
              <ol>
                <li>Drop your CV as PDF, Word or Markdown.</li>
                <li>Choose your country.</li>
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
          <p><strong>Settings</strong> switches the theme — System, Light or Dark — and holds <strong>Export data</strong> and <strong>Clear data</strong>. Your CV and job text go only to the model provider that reads them.</p>
        </>
      ) : (
        <>
          <p>Your CV, jobs and decisions are stored locally. There is no account and no JobPilot database.</p>
          <p><strong>Settings</strong> switches the theme — System, Light or Dark — and holds <strong>Export data</strong> and <strong>Clear data</strong>. Your CV and job text go only to the model provider that reads them; this site supplies the keys and pays for the requests.</p>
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
