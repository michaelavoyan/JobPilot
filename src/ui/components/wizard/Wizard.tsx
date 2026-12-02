import { SearchRun } from "../RunControls.tsx";
import { CompaniesStep } from "./CompaniesStep.tsx";
import { CvStep } from "./CvStep.tsx";
import { FieldStep } from "./FieldStep.tsx";
import { InterestsStep } from "./InterestsStep.tsx";
import { MarketStep } from "./MarketStep.tsx";
import { SettingsPanel } from "../SettingsPanel.tsx";

/**
 * The five things a search needs, in the order a person decides them.
 * No step numbers: the order is the page, not a checklist.
 */
export function Wizard({ settingsOn = true }: { settingsOn?: boolean }) {
  return (
    <section className="wizard">
      <CvStep />
      <FieldStep />
      <MarketStep />
      <CompaniesStep />
      <InterestsStep />
      {settingsOn && <SettingsPanel />}
      <SearchRun />
    </section>
  );
}
