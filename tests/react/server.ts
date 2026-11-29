import { vi } from "vitest";
import type {
  Decision,
  ScoredJob,
  Stage,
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
  failJobs?: boolean;
  failFeedback?: boolean;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * A stand-in for the API that keeps the state a real one would: decisions hide
 * postings, undo puts them back, and the threshold filters the list. Tests can
 * flip the failure switches mid-run.
 */
export function fakeServer(options: Options = {}) {
  const server = {
    jobs: options.jobs ?? [jobFixture],
    decisions: options.decisions ?? [],
    boards: options.boards ?? 28,
    failJobs: options.failJobs ?? false,
    failFeedback: options.failFeedback ?? false,
    calls: [] as Call[],
  };

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      server.calls.push({ url, method, body: init?.body ? String(init.body) : undefined });

      if (url.includes("/api/state")) return json({ ...stateFixture, boards: server.boards });

      if (url.includes("/api/jobs")) {
        if (server.failJobs) throw new Error("offline");
        const min = Number(new URL(url, "http://localhost").searchParams.get("min") ?? 65);
        const decided = new Set(server.decisions.map((d) => d.jobId));
        const visible = server.jobs.filter((job) => job.score >= min && !decided.has(job.id));
        return json({ jobs: visible, total: visible.length, postings: 1726 });
      }

      if (url.includes("/api/decisions")) return json({ decisions: server.decisions });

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
