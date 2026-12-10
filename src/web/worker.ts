import "./shims/process.ts";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { setSqlite3 } from "./shims/sqlite.ts";
import { hydrateFs } from "./shims/fs.ts";
import { seedTemplates } from "./templates.ts";
import { SETTINGS_ON } from "./build.ts";
import { applySettings, loadSettings } from "./settings.ts";
import type { Backend } from "./api.ts";

type Incoming =
  | { type: "request"; id: number; url: string; method: string; body?: Record<string, unknown> }
  | { type: "upload"; id: number; name: string; bytes: ArrayBuffer }
  | { type: "export"; id: number }
  | { type: "import"; id: number; bytes: ArrayBuffer }
  | { type: "run"; id: number; url: string }
  | { type: "cancel"; id: number };

const uploads = new Map<number, AbortController>();

let ready: Promise<Backend> | null = null;

function backend(): Promise<Backend> {
  if (!ready) {
    ready = (async () => {
      // Ask the browser not to evict this origin's data under pressure.
      void navigator.storage.persist?.();

      const root = await navigator.storage.getDirectory();
      const config = await root.getDirectoryHandle("config", { create: true });
      await config.getDirectoryHandle("backups", { create: true });

      const sqlite3 = await sqlite3InitModule();
      setSqlite3(sqlite3);

      await hydrateFs();
      // Allowlisted ATS hosts are fetched through the Worker route; some send
      // no CORS headers and one needs a per-tenant header.
      {
        const { envObject } = await import("../engine/util.ts");
        envObject().ATS_PROXY = "1";
        // Each run reads the public Israeli company list as an extra source of
        // names. It is IL-only and skipped for other markets in the pipeline.
        envObject().COMPANY_LIST = "1";
      }
      seedTemplates();
      applySettings(loadSettings());

      // Owner mode: the engine calls the Worker proxy and never sees a key.
      if (!SETTINGS_ON) {
        const { envObject } = await import("../engine/util.ts");
        const owner = envObject();
        owner.LLM_PROXY = "1";
        owner.SEARCH_PROXY = "1";
      }

      // Engine modules read the shimmed filesystem and sqlite at import time.
      const { Backend } = await import("./api.ts");
      return new Backend();
    })();
  }
  return ready;
}

self.onmessage = async (event: MessageEvent<Incoming>) => {
  const data = event.data;
  try {
    const api = await backend();

    if (data.type === "request") {
      const result = await api.request(data.url, data.method, data.body);
      postMessage({ type: "response", id: data.id, status: result.status, body: result.body });
      return;
    }

    if (data.type === "upload") {
      const controller = new AbortController();
      uploads.set(data.id, controller);
      let result;
      try {
        result = await api.uploadCv(data.name, new Uint8Array(data.bytes), controller.signal);
      } finally {
        uploads.delete(data.id);
      }
      postMessage({ type: "response", id: data.id, status: result.status, body: result.body });
      return;
    }

    if (data.type === "export") {
      const bytes = api.exportBundle();
      postMessage({
        type: "bytes",
        id: data.id,
        bytes: bytes.buffer,
        filename: "jobpilot-backup.zip",
      });
      return;
    }

    if (data.type === "import") {
      const result = await api.importBundle(new Uint8Array(data.bytes));
      postMessage({ type: "response", id: data.id, status: result.status, body: result.body });
      return;
    }

    if (data.type === "run") {
      await api.run(data.url, (kind, payload) => {
        // Events keep flowing after a stop request: the engine still has to
        // send the final "done", and a closed stream ignores it anyway.
        postMessage({ type: "event", id: data.id, event: kind, data: payload });
      });
      return;
    }

    if (data.type === "cancel") {
      api.cancel();
      uploads.get(data.id)?.abort();
    }
  } catch (error) {
    const message = (error as Error).message;
    if (data.type === "request" || data.type === "upload" || data.type === "import") {
      postMessage({ type: "failed", id: data.id, message });
    } else if (data.type === "run") {
      postMessage({
        type: "event",
        id: data.id,
        event: "done",
        data: { code: 1, summary: null, error: message },
      });
    }
  }
};
