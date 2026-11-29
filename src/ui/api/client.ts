import type {
  DecisionsResponse,
  JobsResponse,
  LearningResponse,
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

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new ApiError(res.status, await messageOf(res));
  return (await res.json()) as T;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new ApiError(res.status, await messageOf(res));
  return (await res.json()) as T;
}

export const api = {
  getState: (): Promise<StateResponse> => getJson("/api/state"),

  getJobs: (min: number, limit = 500): Promise<JobsResponse> =>
    getJson(`/api/jobs?min=${min}&limit=${limit}`),

  getDecisions: (): Promise<DecisionsResponse> => getJson("/api/decisions"),

  getLearning: (): Promise<LearningResponse> => getJson("/api/learning"),

  feedback: (jobId: string, label: Stage, note?: string) =>
    postJson("/api/feedback", { jobId, label, note }),

  undo: (jobId: string) => postJson("/api/undo", { jobId }),

  undoAll: () => postJson("/api/undo", { all: true }),
};
