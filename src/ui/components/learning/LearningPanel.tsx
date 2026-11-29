import type { ReactNode } from "react";
import type {
  LearningResponse,
  ShadowView,
  TrackCalibration,
} from "../../../shared/api.ts";
import { useLearning } from "../../hooks/useLearning.ts";
import { useFilterStore } from "../../state/filter.ts";
import { ConstraintRow } from "./ConstraintRow.tsx";

function percent(value: number): string {
  return Math.round(value * 100) + "%";
}

/** Tracks weighted by how many decisions each one actually has. */
function medianText(
  tracks: TrackCalibration[],
  key: "appliedMedian" | "skippedMedian",
): number | null {
  const known = tracks
    .map((track) => ({ track, value: track[key] }))
    .filter((entry): entry is { track: TrackCalibration; value: number } =>
      typeof entry.value === "number",
    );
  if (!known.length) return null;
  const total = known.reduce(
    (sum, entry) => sum + entry.value * (entry.track.applied + entry.track.skipped),
    0,
  );
  const weight = known.reduce(
    (sum, entry) => sum + entry.track.applied + entry.track.skipped,
    0,
  );
  return Math.round(total / weight);
}

/**
 * What the page is allowed to claim from the user's own decisions. Every gate
 * is stated rather than glossed: two decisions are not a bar, and four pairs
 * are not a comparison.
 */
function comparisonText(shadow: ShadowView | null): string {
  if (!shadow) return "";
  const parts: string[] = [];
  const comparison = shadow.comparison;

  if (!comparison) {
    parts.push(
      `Scored both ways on ${shadow.labelled} labelled posting${shadow.labelled === 1 ? "" : "s"}; ` +
        `needs ${shadow.needed} before the two can be compared.`,
    );
    return parts.join(" — ");
  }

  if (comparison.precision) {
    parts.push(
      `Of your top ${comparison.precision.k} labelled postings, ` +
        `${percent(comparison.precision.learned)} were ones you applied to ` +
        `(${percent(comparison.precision.baseline)} without learning).`,
    );
  }
  if (shadow.labelled < shadow.solidAt) {
    parts.push(
      `direction only: ${shadow.labelled} of the ${shadow.solidAt} pairs a firm comparison needs.`,
    );
  }
  if (comparison.aucLearned !== null) {
    parts.push(
      `Applied jobs outrank skipped ones ${percent(comparison.aucLearned)} of the time` +
        (comparison.interval
          ? ` (95% range ${percent(comparison.interval.low)}–${percent(comparison.interval.high)})`
          : "") +
        (comparison.aucBaseline !== null
          ? `, without learning ${percent(comparison.aucBaseline)}`
          : ""),
    );
    if (comparison.interval && comparison.interval.low <= 0.5) {
      parts.push("too early to call that an improvement.");
    }
  } else {
    parts.push("Scored both ways, but not enough labelled pairs to compare yet.");
  }
  return parts.join(" — ");
}

export function LearningPanel() {
  const learning = useLearning();
  const setMin = useFilterStore((state) => state.setMin);
  const data: LearningResponse | undefined = learning.data;

  if (!data) return null;

  const proposed = data.constraints.filter((c) => c.status === "proposed");
  const confirmed = data.constraints.filter((c) => c.status === "confirmed");
  const labelled = data.applied + data.skipped;

  // No decisions and no proposals: there is nothing honest to show.
  if (!labelled && !proposed.length) return null;

  const appliedMedian = medianText(data.tracks, "appliedMedian");
  const skippedMedian = medianText(data.tracks, "skippedMedian");
  const enough = data.enoughLabels && appliedMedian !== null && skippedMedian !== null;

  const evidence: ReactNode[] = [];
  if (enough) {
    evidence.push(
      `Your applications score around ${appliedMedian}; the ones you skip around ${skippedMedian}.`,
    );
    if (data.suggestedMinScore !== null) {
      evidence.push(`Your own decisions put the bar at about ${data.suggestedMinScore}.`);
    }
  } else {
    evidence.push("Not enough decisions yet to tell where your bar sits.");
  }
  if (data.preferences.length) {
    evidence.push(
      "Roles you accept mention " +
        data.preferences.map((preference) => preference.term).join(", ") +
        " more often.",
    );
  }

  return (
    <section className="learning" id="learning">
      <h2>Learning</h2>
      <p className="note" id="learningSummary">
        {data.applied} applied · {data.skipped} skipped
      </p>
      <p className="note" id="learningEvidence">
        {evidence.join(" ")}
        {enough && data.suggestedMinScore !== null && (
          <button
            type="button"
            className="ghost threshold-button"
            onClick={() => setMin(data.suggestedMinScore as number)}
          >
            Use it
          </button>
        )}
      </p>
      <p className="note" id="learningComparison">
        {comparisonText(data.shadow)}
      </p>

      <div id="constraints">
        {proposed.map((constraint) => (
          <ConstraintRow
            key={constraint.id}
            constraint={constraint}
            actions={[
              { label: "Keep", status: "confirmed" },
              { label: "Ignore", status: "rejected" },
            ]}
          />
        ))}
        {/* Confirmed constraints change scoring, so they stay visible and
            removable: a wrong inference must never be permanent. */}
        {confirmed.map((constraint) => (
          <ConstraintRow
            key={constraint.id}
            constraint={constraint}
            actions={[{ label: "Remove", status: "rejected" }]}
          />
        ))}
      </div>
    </section>
  );
}
