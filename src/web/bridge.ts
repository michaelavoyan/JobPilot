/**
 * The UI already speaks to `/api/*` with fetch and EventSource. In the web
 * build those two globals are routed to the worker instead of a server, so the
 * page code does not need to know the difference.
 */

interface Pending {
  resolve: (response: { status: number; body: unknown }) => void;
  reject: (error: Error) => void;
}

type Listener = (event: { data: string }) => void;

class WorkerEventSource {
  onerror: (() => void) | null = null;
  private readonly listeners = new Map<string, Listener[]>();
  private readonly id: number;

  constructor(url: string) {
    this.id = nextId();
    sources.set(this.id, this);
    worker.postMessage({ type: "run", id: this.id, url });
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  close(): void {
    sources.delete(this.id);
    worker.postMessage({ type: "cancel", id: this.id });
  }

  /**
   * Asks the engine to stop without closing the stream, so the final "done"
   * still arrives and the page can say what state the run ended in.
   */
  stop(): void {
    worker.postMessage({ type: "cancel", id: this.id });
  }

  emit(type: string, data: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ data: JSON.stringify(data) });
    }
  }

  fail(): void {
    this.onerror?.();
  }
}

let next = 1;
const nextId = () => next++;
const pending = new Map<number, Pending>();
const pendingBytes = new Map<
  number,
  (value: { bytes: ArrayBuffer; filename: string }) => void
>();
const sources = new Map<number, WorkerEventSource>();
let worker: Worker;

export function installBridge(instance: Worker): void {
  worker = instance;

  worker.onmessage = (
    event: MessageEvent<
      | { type: "response"; id: number; status: number; body: unknown }
      | { type: "event"; id: number; event: string; data: unknown }
      | { type: "failed"; id: number; message: string }
      | { type: "bytes"; id: number; bytes: ArrayBuffer; filename: string }
    >,
  ) => {
    const data = event.data;
    if (data.type === "response") {
      pending.get(data.id)?.resolve({ status: data.status, body: data.body });
      pending.delete(data.id);
      return;
    }
    if (data.type === "bytes") {
      pendingBytes.get(data.id)?.(data);
      pendingBytes.delete(data.id);
      return;
    }
    if (data.type === "failed") {
      pending.get(data.id)?.reject(new Error(data.message));
      pending.delete(data.id);
      return;
    }
    sources.get(data.id)?.emit(data.event, data.data);
  };

  const realFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (!url.startsWith("/api/")) return realFetch(input, init);

    if (url === "/api/export") {
      const id = nextId();
      const response = new Promise<{ bytes: ArrayBuffer; filename: string }>((resolve) => {
        pendingBytes.set(id, resolve);
      });
      worker.postMessage({ type: "export", id });
      const result = await response;
      return new Response(result.bytes, {
        status: 200,
        headers: {
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="${result.filename}"`,
        },
      });
    }

    const body = init?.body;
    if (body instanceof File && url === "/api/import") {
      const id = nextId();
      const response = new Promise<{ status: number; body: unknown }>((resolve, reject) => {
        pending.set(id, { resolve, reject });
      });
      worker.postMessage(
        { type: "import", id, bytes: await body.arrayBuffer() },
        [],
      );
      const result = await response;
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { "content-type": "application/json" },
      });
    }

    if (body instanceof File) {
      const id = nextId();
      const response = new Promise<{ status: number; body: unknown }>((resolve, reject) => {
        pending.set(id, { resolve, reject });
      });
      // Stopping a CV read tells the worker to discard it, then rejects the
      // request so the mutation sees an abort instead of a hung promise.
      init?.signal?.addEventListener(
        "abort",
        () => {
          worker.postMessage({ type: "cancel", id });
          pending.get(id)?.reject(new DOMException("stopped", "AbortError"));
          pending.delete(id);
        },
        { once: true },
      );
      worker.postMessage(
        { type: "upload", id, name: body.name, bytes: await body.arrayBuffer() },
        [],
      );
      const result = await response;
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { "content-type": "application/json" },
      });
    }

    const id = nextId();
    const response = new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      pending.set(id, { resolve, reject });
    });
    worker.postMessage({
      type: "request",
      id,
      url,
      method: init?.method ?? "GET",
      body: typeof body === "string" ? JSON.parse(body) : undefined,
    });
    const result = await response;
    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: { "content-type": "application/json" },
    });
  };

  globalThis.EventSource = WorkerEventSource as unknown as typeof EventSource;
}
