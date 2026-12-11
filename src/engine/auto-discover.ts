import type { Db } from "../storage/db.ts";
import { listBoards, setMeta, upsertBoards } from "../storage/db.ts";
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
 * The directory grows on every run: each one searches every city in the market
 * against every ATS domain, plus the plan's own queries. The plan's queries add
 * targets the city sweep cannot express; they do not replace it, so no part of
 * the market is skipped. Every query spends search quota — that cost is the
 * price of not missing a good employer.
 */
const AUTO_DISCOVER = {
  /** Bump when the discovery rule changes; the next run uses it immediately. */
  rulesVersion: "4",
} as const;

const META_KEY = "auto-discovery.at";
const RULES_KEY = "auto-discovery.rules";

export interface AutoDiscoverResult {
  added: number;
  matchedRoles: number;
}

/**
 * Discovers companies for the profile's fields, on every run. Returns null only
 * when there is no search key or no readable profile — never an error the run
 * has to handle.
 */
export async function discoverBeforeRun(
  db: Db,
  market: Market,
  now: Date = new Date(),
): Promise<AutoDiscoverResult | null> {
  const boards = listBoards(db, false);
  if (!searchConfigured()) return null;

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
  // The sweep is the floor, not the fallback: the plan's queries are added on
  // top, so a narrow plan cannot hide the rest of the market.
  const queries = [...new Set([...planned, ...buildQueries(market, cities)])];
  const result = await discoverCompanies({
    market,
    cities,
    bands: parseBands("1-20,21-100"),
    queries,
    maxQueries: queries.length,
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
