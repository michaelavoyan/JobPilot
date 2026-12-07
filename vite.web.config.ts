import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * The local-first web build. The page runs the engine in a worker and keeps
 * every byte in the browser; there is no server.
 */
/**
 * The Worker answers /debug from DEBUG_UI and the caller's address. Locally
 * there is no Worker, so the dev and preview servers answer true: the page a
 * developer runs shows diagnostics, the deployed page does not.
 */
function debugRoute(): Plugin {
  const install = (server: {
    middlewares: {
      use: (
        handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void,
      ) => void;
    };
  }) => {
    server.middlewares.use((req, res, next) => {
      if ((req.url ?? "").split("?")[0] !== "/debug") return next();
      res.setHeader("content-type", "application/json");
      // The docs screenshot must show what a visitor sees: SHOT_DEBUG=0.
      res.end(JSON.stringify({ debug: process.env.SHOT_DEBUG !== "0" }));
    });
  };
  return { name: "jobpilot-debug", configureServer: install, configurePreviewServer: install };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  const raw = process.env.IS_SETTINGS_ON ?? env.IS_SETTINGS_ON;
  const value = raw?.toLowerCase();
  if (value !== "true" && value !== "false") {
    throw new Error(
      "IS_SETTINGS_ON must be set to true or false. " +
        "Set it in .env locally or as a repository secret in CI.",
    );
  }

  return {
  root: "src/web",
  plugins: [react(), debugRoute()],
  define: {
    __SETTINGS_ON__: JSON.stringify(value === "true"),
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      "node:sqlite": resolve("src/web/shims/sqlite.ts"),
      "node:fs": resolve("src/web/shims/fs.ts"),
      "node:path": resolve("node_modules/path-browserify/index.js"),
      "node:crypto": resolve("src/web/shims/crypto.ts"),
      "node:os": resolve("src/web/shims/os.ts"),
      "node:url": resolve("src/web/shims/url.ts"),
      "node:child_process": resolve("src/web/shims/child_process.ts"),
    },
  },
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
    sourcemap: true,
    target: "es2022",
  },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  server: {
    port: 5174,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  preview: {
    port: 5174,
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
  };
});
