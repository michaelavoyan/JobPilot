import { vi } from "vitest";
import type {
  Decision,
  LearningResponse,
  ScoredJob,
  Stage,
  StateResponse,
} from "../../src/shared/api.ts";
import { stateFixture } from "./helpers.tsx";

export const jobFixture: ScoredJob = {
  id: "abc123",
  source: "greenhouse",
  company: "Via",
  title: "Mobile Team Lead",
  url: "https://example.com/1",
  locations: ["Tel Aviv"],
  remote: false,
  lang: "en",
  country: "IL",
  track: "b_senior_em",
  score: 84,
  reasons: ["direct domain match"],
  flags: ["team_size_unspecified"],
};

export interface Call {
  url: string;
  method: string;
  body?: string;
}

interface Options {
  jobs?: ScoredJob[];
  decisions?: Decision[];
  boards?: number;
  interests?: string[];
  learning?: LearningResponse;
  state?: Partial<StateResponse>;
  failJobs?: boolean;
  failFeedback?: boolean;
  failCv?: boolean;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export const emptyLearning: LearningResponse = {
  applied: 0,
  skipped: 0,
  enoughLabels: false,
  tracks: [],
  suggestedMinScore: null,
  preferences: [],
  constraints: [],
  shadow: null,
};

function bodyOf(init?: RequestInit): Record<string, unknown> {
  try {
    return JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * A stand-in for the API that keeps the state a real one would: decisions hide
 * postings, undo puts them back, a profile write changes what /api/state
 * returns, and the threshold filters the list. Tests flip failure switches or
 * hold the CV response mid-run.
 */
export function fakeServer(options: Options = {}) {
  const server = {
    jobs: options.jobs ?? [jobFixture],
    decisions: options.decisions ?? [],
    state: {
      ...stateFixture,
      boards: options.boards ?? stateFixture.boards,
      interests: options.interests ?? stateFixture.interests,
      ...options.state,
    } as StateResponse,
    learning: options.learning ?? emptyLearning,
    failJobs: options.failJobs ?? false,
    failFeedback: options.failFeedback ?? false,
    failCv: options.failCv ?? false,
    cvGate: null as Promise<void> | null,
    calls: [] as Call[],
  };

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      server.calls.push({ url, method, body: init?.body ? String(init.body) : undefined });

      if (url.includes("/api/state")) return json(server.state);
      if (url.includes("/api/reset")) return json({ ok: true });
      if (url.includes("/api/export")) {
        return new Response(new Blob(["zip"], { type: "application/zip" }), {
          status: 200,
          headers: { "content-type": "application/zip" },
        });
      }
      if (url.includes("/api/import")) return json({ ok: true });

      if (url.includes("/api/jobs")) {
        if (server.failJobs) throw new Error("offline");
        const params = new URL(url, "http://localhost").searchParams;
        const min = Number(params.get("min") ?? 1);
        const query = (params.get("q") ?? "").toLowerCase();
        const remoteOnly = params.get("remote") === "1";
        const decided = new Set(server.decisions.map((d) => d.jobId));
        const visible = server.jobs
          .filter(
            (job) =>
              job.score >= min &&
              !decided.has(job.id) &&
              (!remoteOnly || job.remote) &&
              (!query ||
                job.title.toLowerCase().includes(query) ||
                job.company.toLowerCase().includes(query)),
          )
          .sort((a, b) =>
            params.get("sort") === "newest"
              ? String(b.postedAt ?? "").localeCompare(String(a.postedAt ?? ""))
              : b.score - a.score,
          );
        return json({ jobs: visible, total: visible.length, postings: 1726 });
      }

      if (url.includes("/api/decisions")) return json({ decisions: server.decisions });

      if (url.includes("/api/settings")) {
        return json({
          provider: null,
          model: null,
          searchProvider: null,
          hasLlmKey: false,
          hasSearchKey: false,
          googleCx: null,
        });
      }

      if (url.includes("/api/learning/constraint")) {
        const body = bodyOf(init) as { id?: string; status?: "confirmed" | "rejected" };
        server.learning = {
          ...server.learning,
          constraints: server.learning.constraints.map((constraint) =>
            constraint.id === body.id && body.status
              ? { ...constraint, status: body.status }
              : constraint,
          ),
        };
        return json({ ok: true });
      }

      if (url.includes("/api/learning")) return json(server.learning);

      if (url.includes("/api/cv")) {
        if (server.cvGate) await server.cvGate;
        if (server.failCv) return json({ error: "could not read that file" }, 400);
        const name = new URL(url, "http://localhost").searchParams.get("name") ?? "cv.pdf";
        server.state = {
          ...server.state,
          profile: server.state.profile
            ? { ...server.state.profile, cvFile: name, years: 19, managementYears: 9 }
            : null,
        };
        return json({
          profile: {
            name: "",
            headline: "",
            years: 19,
            managementYears: 9,
            domains: [],
            stack: [],
          },
          characters: 1000,
        });
      }

      if (url.includes("/api/field")) {
        const body = bodyOf(init);
        const field = String(body.field ?? "");
        const also = Array.isArray(body.also) ? body.also.map(String) : [];
        server.state = {
          ...server.state,
          profile: server.state.profile
            ? { ...server.state.profile, field, alsoFields: also }
            : null,
        };
        return json({ field, also });
      }

      if (url.includes("/api/market")) {
        const market = String(bodyOf(init).market ?? "");
        const currency = market === "il" ? "ILS" : "USD";
        server.state = {
          ...server.state,
          market: { country: market.toUpperCase(), currency, period: "month" },
        };
        return json({ market: server.state.market });
      }

      if (url.includes("/api/interests")) {
        const interests = (bodyOf(init).interests ?? []) as string[];
        server.state = { ...server.state, interests };
        return json({ interests });
      }

      if (url.includes("/api/discover")) {
        const target = String(bodyOf(init).url ?? "");
        if (!/^https?:\/\//i.test(target)) {
          return json({ error: "a careers page URL is required" }, 400);
        }
        server.state = { ...server.state, boards: server.state.boards + 1 };
        return json({ company: { name: "Acme", source: "lever" }, boards: server.state.boards, note: null });
      }

      if (url.includes("/api/feedback")) {
        if (server.failFeedback) return json({ error: "no" }, 500);
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          jobId: string;
          label: Stage;
          note?: string;
        };
        const job = server.jobs.find((entry) => entry.id === body.jobId);
        server.decisions = [
          {
            jobId: body.jobId,
            label: body.label,
            company: job?.company ?? "",
            title: job?.title ?? "",
            at: new Date().toISOString(),
          },
          ...server.decisions.filter((entry) => entry.jobId !== body.jobId),
        ];
        return json({ ok: true });
      }

      if (url.includes("/api/undo")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { jobId?: string; all?: boolean };
        if (body.all) server.decisions = [];
        else server.decisions = server.decisions.filter((entry) => entry.jobId !== body.jobId);
        return json({ ok: true });
      }

      return json({ ok: true });
    }),
  );

  return server;
}
