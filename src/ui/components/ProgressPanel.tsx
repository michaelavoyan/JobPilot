import { useEffect, useState } from "react";

type Props = {
  open: boolean;
  title: string;
  steps: string[];
  note?: string;
  foot?: string;
  /** How long a step is shown before the next one is highlighted. */
  intervalMs?: number;
  /** A labelled stop, never a bare close: it ends the work, not the panel. */
  onStop?: () => void;
};

/**
 * Explains a long model-backed call stage by stage. It advances on a timer and
 * stops on the last step: it reports what the work is, and never claims it is
 * finished.
 */
export function ProgressPanel({
  open,
  title,
  steps,
  note,
  foot,
  intervalMs = 4_000,
  onStop,
}: Props) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    const timer = setInterval(
      () => setStep((value) => Math.min(steps.length - 1, value + 1)),
      intervalMs,
    );
    return () => clearInterval(timer);
  }, [open, steps.length, intervalMs]);

  if (!open) return null;

  return (
    <aside className="run-progress" role="complementary" aria-live="polite">
      <h3>
        <span className="spinner" /> {title}
      </h3>
      <ol>
        {steps.map((text, index) => (
          <li key={text} className={index < step ? "done" : index === step ? "active" : ""}>
            {text}
          </li>
        ))}
      </ol>
      {note ? <p className="note">Working on: {note}</p> : null}
      {foot ? <p className="note">{foot}</p> : null}
      {onStop ? (
        <button type="button" className="ghost stop" onClick={onStop}>
          Stop
        </button>
      ) : null}
    </aside>
  );
}
