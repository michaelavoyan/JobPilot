import { Header } from "./components/Header.tsx";
import { Matches } from "./components/matches/Matches.tsx";
import { Toast } from "./components/Toast.tsx";

export default function App() {
  return (
    <>
      <Header />
      {/* Temporary until the wizard lands in R3: the results are the only column. */}
      <main className="only-results">
        <Matches />
      </main>
      <Toast />
    </>
  );
}
