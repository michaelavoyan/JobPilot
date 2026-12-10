import { anySignal, env, getRunSignal } from "../util.ts";
import { getJson } from "./types.ts";

const TIMEOUT = 30_000;

/**
 * JSON from an ATS that may not allow browser origins. On the site the Worker
 * route forwards an allowlisted host; in Node the request goes direct.
 */
export async function atsJson(
  url: string,
  headers: Record<string, string> = {},
): Promise<unknown> {
  if (!env("ATS_PROXY")) return getJson(url, headers);

  const res = await fetch(`/api/ats?url=${encodeURIComponent(url)}`, {
    signal: anySignal(AbortSignal.timeout(TIMEOUT), getRunSignal()),
  });
  if (!res.ok) {
    throw new Error(`ats proxy HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res.json();
}

/** The same route for an endpoint that only answers POST, such as Workday. */
export async function atsPost(url: string, body: unknown): Promise<unknown> {
  const signal = anySignal(AbortSignal.timeout(TIMEOUT), getRunSignal());

  if (!env("ATS_PROXY")) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "user-agent": "JobPilot/0.1",
      },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    return res.json();
  }

  const res = await fetch(`/api/ats?url=${encodeURIComponent(url)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    throw new Error(`ats proxy HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res.json();
}
