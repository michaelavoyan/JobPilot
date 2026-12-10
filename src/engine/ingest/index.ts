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
import { jooble } from "./jooble.ts";
import { smartrecruiters } from "./smartrecruiters.ts";
import { workday } from "./workday.ts";
import { deactivateMissing, type Db } from "../../storage/db.ts";
import { warn } from "../util.ts";

export const SOURCES: Source[] = [
  comeet,
  greenhouse,
  lever,
  ashby,
  adzuna,
  jooble,
  remoteok,
  workable,
  hibob,
  smartrecruiters,
  workday,
];

export interface CollectResult {
  jobs: Job[];
  errors: SourceError[];
  perSource: Record<string, number>;
}

/** The adapters a run uses: every platform the market enables, plus the ones
 *  that need no key, unless the market explicitly turns them off. */
export function enabledSourceNames(market: Market): string[] {
  return SOURCES.filter((source) => {
    const setting = market.sources?.[source.name];
    if (setting) return setting.enabled === true;
    return source.defaultOn === true;
  }).map((source) => source.name);
}

export async function collect(
  companies: Company[],
  market: Market,
  db?: Db,
  keywords?: string[],
): Promise<CollectResult> {
  const names = enabledSourceNames(market);
  const enabledSources = SOURCES.filter((source) => names.includes(source.name));

  const ctx: IngestCtx = {
    companies,
    market,
    keywords,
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

    // Only company-scoped sources can infer removal from absence. A feed
    // returns a slice of the market, so an unseen posting is not a closed one.
    if (db && source.feed !== true) {
      const ids = result.jobs.filter((j) => j.source === source.name).map((j) => j.id);
      if (ids.length) deactivateMissing(db, source.name, ids);
    }
  }

  return { jobs, errors, perSource };
}
