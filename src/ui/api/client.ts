import type {
  CvResponse,
  DecisionsResponse,
  InterestsResponse,
  JobsResponse,
  LearningResponse,
  MarketResponse,
  SettingsView,
  Stage,
  StateResponse,
} from "../../shared/api.ts";

/** A failed request, with the server's own message when it gave one. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function messageOf(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  if (!text) return `HTTP ${res.status}`;
  try {
    const body = JSON.parse(text) as { error?: unknown };
    if (typeof body.error === "string" && body.error) return body.error;
  } catch {
    /* not JSON: the text itself is the message */
  }
  return text.slice(0, 300);
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new ApiError(res.status, await messageOf(res));
  return (await res.json()) as T;
}

function getJson<T>(url: string): Promise<T> {
  return request<T>(url);
}

function postJson<T>(url: string, body: unknown): Promise<T> {
  return request<T>(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export const api = {
  getState: (): Promise<StateResponse> => getJson("/api/state"),

  getJobs: (options: {
    min?: number;
    q?: string;
    remote?: boolean;
    sort?: "fit" | "newest";
    limit?: number;
  } = {}): Promise<JobsResponse> => {
    const params = new URLSearchParams();
    if (options.min !== undefined) params.set("min", String(options.min));
    if (options.q) params.set("q", options.q);
    if (options.remote) params.set("remote", "1");
    if (options.sort === "newest") params.set("sort", "newest");
    params.set("limit", String(options.limit ?? 300));
    return getJson(`/api/jobs?${params.toString()}`);
  },

  getDecisions: (): Promise<DecisionsResponse> => getJson("/api/decisions"),

  getLearning: (): Promise<LearningResponse> => getJson("/api/learning"),

  feedback: (jobId: string, label: Stage, note?: string) =>
    postJson("/api/feedback", { jobId, label, note }),

  undo: (jobId: string) => postJson("/api/undo", { jobId }),

  undoAll: () => postJson("/api/undo", { all: true }),

  uploadCv: (file: File, signal?: AbortSignal): Promise<CvResponse> =>
    request<CvResponse>(`/api/cv?name=${encodeURIComponent(file.name)}`, {
      method: "POST",
      body: file,
      signal,
    }),

  reset: (): Promise<{ ok: boolean }> => postJson("/api/reset", {}),

  setMarket: (market: string): Promise<MarketResponse> =>
    postJson("/api/market", { market }),

  setInterests: (interests: string[]): Promise<InterestsResponse> =>
    postJson("/api/interests", { interests }),

  setConstraint: (id: string, status: "confirmed" | "rejected") =>
    postJson("/api/learning/constraint", { id, status }),

  getSettings: (): Promise<SettingsView> => getJson("/api/settings"),

  saveSettings: (settings: {
    provider?: string;
    llmKey?: string;
    model?: string;
    searchProvider?: string;
    searchKey?: string;
    googleCx?: string;
  }): Promise<SettingsView> => postJson("/api/settings", settings),

  exportData: async (): Promise<Blob> => {
    const res = await fetch("/api/export");
    if (!res.ok) throw new ApiError(res.status, await messageOf(res));
    return res.blob();
  },

  importData: async (file: File): Promise<{ ok: true }> => {
    const res = await fetch("/api/import", { method: "POST", body: file });
    if (!res.ok) throw new ApiError(res.status, await messageOf(res));
    return (await res.json()) as { ok: true };
  },
};
