/**
 * R0 shell. The screen is still served by the legacy page while UI_IMPL is
 * legacy; this exists to prove the toolchain, the flag and the build.
 */
export default function App() {
  return (
    <header>
      <div className="brand">
        <span className="mark">JP</span>
        <div>
          <h1>JobPilot</h1>
          <p id="subtitle">find your next role</p>
        </div>
      </div>
      <div className="pills" id="pills" />
    </header>
  );
}
