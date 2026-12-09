import type { Db } from "../storage/db.ts";
import { getMeta, listBoards, setMeta, upsertBoards } from "../storage/db.ts";
import type { Market } from "./config.ts";
import {
  enabledTracksForFields,
  fieldsForProfile,
  loadProfile,
  loadTracks,
} from "./config.ts";
import { fieldTitleMatcher, fieldsTitleMatcher } from "./filter/title.ts";
import {
  buildQueries,
  discoverCompanies,
  marketCities,
  parseBands,
  searchConfigured,
} from "./discovery.ts";
import { log } from "./util.ts";
import { loadPlan } from "./plan.ts";

/**
 * The directory grows without a control. The first run in a browser buys a
 * useful base; later runs only top it up, at most weekly, because every query
 * spends search quota.
 */
export const AUTO_DISCOVER = {
  intervalDays: 7,
  /** Bump when the discovery rule changes; a new rule runs once immediately. */
  rulesVersion: "2",
} as const;

const META_KEY = "auto-discovery.at";
const RULES_KEY = "auto-discovery.rules";

/**
 * Whether a run should spend search queries on the directory.
 *
 * The check happens at the start of a run; there is no background timer. It
 * passes when the last look is more than a week old, or more than an hour old
 * while the directory has fewer than ten boards: after a reset, waiting a week
 * for the next queries leaves the product with almost nothing to read. The
 * hour is a floor, so a thin directory does not spend queries on every run.
 */
export const THIN_DIRECTORY = 10;

export function dueForDiscovery(
  lastAt: string | undefined,
  now: Date,
  configured: boolean,
  boards = Number.POSITIVE_INFINITY,
): boolean {
  if (!configured) return false;
  if (!lastAt) return true;
  const last = Date.parse(lastAt);
  if (!Number.isFinite(last)) return true;
  const intervalDays = boards < THIN_DIRECTORY ? 1 / 24 : AUTO_DISCOVER.intervalDays;
  return now.getTime() - last >= intervalDays * 86_400_000;
}

export interface AutoDiscoverResult {
  added: number;
  matchedRoles: number;
}

/**
 * Discovers companies for the profile's fields. Returns null when the directory
 * is full enough, the timer has not elapsed, there is no search key, or there is
 * no readable profile — never an error the run has to handle.
 */
export async function discoverIfDue(
  db: Db,
  market: Market,
  now: Date = new Date(),
): Promise<AutoDiscoverResult | null> {
  const boards = listBoards(db, false);
  const rulesCurrent = getMeta(db, RULES_KEY) === AUTO_DISCOVER.rulesVersion;
  if (!rulesCurrent && !searchConfigured()) return null;
  if (rulesCurrent && !dueForDiscovery(getMeta(db, META_KEY), now, searchConfigured(), boards.length)) {
    return null;
  }

  // The run plan defines the target; without one there is nothing to filter
  // discovery by, so fall back to the profile's field and stored tracks.
  const plan = loadPlan();
  let titles;
  if (plan) {
    titles = fieldTitleMatcher(plan.field, plan.tracks, market);
  } else {
    let profile;
    try {
      profile = loadProfile();
    } catch {
      return null;
    }
    titles = fieldsTitleMatcher(
      fieldsForProfile(profile),
      enabledTracksForFields(loadTracks(), fieldsForProfile(profile)),
      market,
    );
  }

  const cities = marketCities(market);
  const planned = plan?.discovery.queries ?? [];
  const result = await discoverCompanies({
    market,
    cities,
    bands: parseBands("1-20,21-100"),
    // The plan's queries when it has any, otherwise every city and domain.
    queries: planned.length ? planned : undefined,
    maxQueries: planned.length ? planned.length : buildQueries(market, cities).length,
    titles,
  });

  const known = new Set(boards.map((board) => `${board.ats}:${board.ident}`));
  const fresh = result.boards.filter(
    (board) => !known.has(`${board.ats}:${board.slug ?? board.uid}`),
  );
  if (fresh.length) {
    upsertBoards(
      db,
      fresh.map((board) => ({
        ats: board.ats,
        ident: board.slug ?? board.uid!,
        token: board.token,
        name: board.name,
        openRoles: board.openRoles,
      })),
    );
  }

  const matchedRoles = result.boards.reduce(
    (total, board) => total + (board.matchedRoles ?? board.openRoles),
    0,
  );
  setMeta(db, META_KEY, now.toISOString());
  setMeta(db, RULES_KEY, AUTO_DISCOVER.rulesVersion);

  if (fresh.length) {
    log(
      `directory: ${fresh.length} new board(s), ` +
        `${matchedRoles} role(s) in your field — collected in this run`,
    );
  } else if (result.errors.length) {
    log(`directory: discovery found nothing (${result.errors[0]})`);
  } else {
    log("directory: no new boards this time");
  }

  return { added: fresh.length, matchedRoles };
}
