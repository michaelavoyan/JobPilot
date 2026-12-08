import type { Company, Market } from "../config.ts";
import type { Job, SourceError } from "../types.ts";
import type { IngestCtx, Source } from "./types.ts";
import { comeet } from "./comeet.ts";
import { greenhouse } from "./greenhouse.ts";
import { lever } from "./lever.ts";
import { ashby } from "./ashby.ts";
import { remoteok } from "./remoteok.ts";
import { workable } from "./workable.ts";
import { hibob } from "./hibob.ts";
import { adzuna } from "./adzuna.ts";
import { deactivateMissing, type Db } from "../../storage/db.ts";
import { warn } from "../util.ts";

export const SOURCES: Source[] = [
  comeet,
  greenhouse,
  lever,
  ashby,
  adzuna,
  remoteok,
  workable,
  hibob,
];

export interface CollectResult {
  jobs: Job[];
  errors: SourceError[];
  perSource: Record<string, number>;
}

/**
 * The adapters a run may use: those the market enables, narrowed to the plan's
 * selection when the plan named one. Without a plan the market decides.
 */
export function enabledSourceNames(market: Market, allowed?: string[]): string[] {
  return SOURCES.filter(
    (source) =>
      market.sources?.[source.name]?.enabled === true &&
      (!allowed?.length || allowed.includes(source.name)),
  ).map((source) => source.name);
}

export async function collect(
  companies: Company[],
  market: Market,
  db?: Db,
  allowed?: string[],
): Promise<CollectResult> {
  const names = enabledSourceNames(market, allowed);
  const enabledSources = SOURCES.filter((source) => names.includes(source.name));

  const ctx: IngestCtx = {
    companies,
    market,
    warn: (m) => warn(m),
  };

  const errors: SourceError[] = [];
  const jobs: Job[] = [];
  const perSource: Record<string, number> = {};

  // Sources are independent: one dying must not take the run down.
  const results = await Promise.all(
    enabledSources.map(async (source) => {
      try {
        return { source, result: await source.fetch(ctx) };
      } catch (err) {
        return {
          source,
          result: { jobs: [], errors: [{ source: source.name, message: (err as Error).message }] },
        };
      }
    }),
  );

  for (const { source, result } of results) {
    jobs.push(...result.jobs);
    errors.push(...result.errors);
    perSource[source.name] = result.jobs.length;

    // Only company-scoped sources can infer removal from absence. A country
    // feed returns a slice, so an unseen posting is not a closed one.
    // Feed sources return a slice of the market; absence is not closure.
    if (db && !["adzuna", "remoteok", "workable"].includes(source.name)) {
      const ids = result.jobs.filter((j) => j.source === source.name).map((j) => j.id);
      if (ids.length) deactivateMissing(db, source.name, ids);
    }
  }

  return { jobs, errors, perSource };
}
