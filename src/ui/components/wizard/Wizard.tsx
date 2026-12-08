import { SearchRun } from "../RunControls.tsx";
import { CvStep } from "./CvStep.tsx";
import { FieldStep } from "./FieldStep.tsx";
import { InterestsStep } from "./InterestsStep.tsx";
import { MarketStep } from "./MarketStep.tsx";

/**
 * The things a search needs, in the order a person decides them. Settings live
 * behind the header's button, not in the flow of the search.
 */
export function Wizard() {
  return (
    <section className="wizard">
      <CvStep />
      <FieldStep />
      <MarketStep />
      <InterestsStep />
      <SearchRun />
    </section>
  );
}
