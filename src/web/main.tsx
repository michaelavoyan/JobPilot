import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import App from "../ui/App.tsx";
import { createQueryClient } from "../ui/state/queries.ts";
import { APP_VERSION, SETTINGS_ON } from "./build.ts";
import { installBridge } from "./bridge.ts";
import "../ui/styles.css";

const container = document.getElementById("root");
if (!container) throw new Error("#root is missing");

const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
installBridge(worker);

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={createQueryClient()}>
      <App settingsOn={SETTINGS_ON} version={APP_VERSION} />
    </QueryClientProvider>
  </StrictMode>,
);
