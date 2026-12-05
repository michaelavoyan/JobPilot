import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import App from "../ui/App.tsx";
import { useDebugStore } from "../ui/state/debug.ts";
import { createQueryClient } from "../ui/state/queries.ts";
import { APP_VERSION, SETTINGS_ON } from "./build.ts";
import { installBridge } from "./bridge.ts";
import "../ui/styles.css";

const container = document.getElementById("root");
if (!container) throw new Error("#root is missing");

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
installBridge(worker);

// The Worker owns DEBUG_UI, so the flag is runtime: a missing route (the dev
// server) or a failed request leaves diagnostics off.
async function loadDebug(): Promise<void> {
  if (new URLSearchParams(location.search).get("debug") === "1") {
    useDebugStore.getState().set(true);
    return;
  }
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

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={createQueryClient()}>
      <App settingsOn={SETTINGS_ON} version={APP_VERSION} />
    </QueryClientProvider>
  </StrictMode>,
);
