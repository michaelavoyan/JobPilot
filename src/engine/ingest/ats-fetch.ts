import { anySignal, env, getRunSignal } from "../util.ts";
import { getJson } from "./types.ts";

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
    signal: anySignal(AbortSignal.timeout(30_000), getRunSignal()),
  });
  if (!res.ok) {
    throw new Error(`ats proxy HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return res.json();
}
