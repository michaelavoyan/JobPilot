import { Footer } from "./components/Footer.tsx";
import { Header } from "./components/Header.tsx";
import { OnboardingGate } from "./components/Onboarding.tsx";
import { Matches } from "./components/matches/Matches.tsx";
import { PrivacyGate } from "./components/Privacy.tsx";
import { Toast } from "./components/Toast.tsx";
import { Wizard } from "./components/wizard/Wizard.tsx";

export default function App({
  settingsOn = true,
  version,
}: {
  settingsOn?: boolean;
  version?: string;
}) {
  return (
    <>
      <Header settingsOn={settingsOn} />
      <main>
        <Wizard settingsOn={settingsOn} />
        <Matches />
      </main>
      <Footer version={version} />
      <OnboardingGate settingsOn={settingsOn} />
      <PrivacyGate ownerMode={!settingsOn} />
      <Toast />
    </>
  );
}
