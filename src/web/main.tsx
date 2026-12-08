import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import App from "../ui/App.tsx";
import { useDebugStore } from "../ui/state/debug.ts";
import { initTheme } from "../ui/theme.ts";
import { createQueryClient } from "../ui/state/queries.ts";
import { APP_VERSION, SETTINGS_ON } from "./build.ts";
import { installBridge } from "./bridge.ts";
import "../ui/styles.css";

const container = document.getElementById("root");
if (!container) throw new Error("#root is missing");

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
installBridge(worker);

// The Worker owns the flag and decides by address; a missing route or a failed
// request leaves diagnostics off. There is no client-side override: an address
// that is not the owner's must not be able to ask for them.
async function loadDebug(): Promise<void> {
  try {
    const response = await fetch("/debug");
    if (!response.ok) return;
    const body = (await response.json()) as { debug?: unknown };
    if (body.debug === true) useDebugStore.getState().set(true);
  } catch {
    // No route, no flag.
  }
}
void loadDebug();
initTheme();

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={createQueryClient()}>
      <App settingsOn={SETTINGS_ON} version={APP_VERSION} />
    </QueryClientProvider>
  </StrictMode>,
);
