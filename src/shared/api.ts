/**
 * DTOs shared by the server and the React page.
 *
 * These describe wire shapes, not domain behaviour. The server annotates the
 * payloads it builds with them, so a route that drifts fails the typecheck
 * instead of surprising the page.
 */

export type Stage =
  | "shortlisted"
  | "applied"
  | "screening"
  | "interview"
  | "offer"
  | "rejected"
  | "skipped";

export interface CompFloor {
  amount?: number;
  currency?: string;
  period?: string;
  raw?: string;
}

export interface ProfileSummary {
  cvFile: string | null;
  field: string;
  /** Adjacent fields searched with the primary one. */
  alsoFields: string[];
  headline: string;
  years: number;
  managementYears: number;
  stack: number;
  domains: number;
  compFloor: CompFloor | null;
  locations: number;
  tracks: { key: string; label: string }[];
}

export interface MarketSummary {
  country: string;
  currency: string;
  period: string;
}

export interface Stats {
  jobs: number;
  active: number;
  scored: number;
  decisions: number;
  rejects: number;
}

export interface RejectCount {
  reason: string;
  n: number;
}

export interface FieldInfo {
  id: string;
  label: string;
}

export interface StateResponse {
  configDir: string;
  llm: { configured: boolean; model: string | null };
  profile: ProfileSummary | null;
  profileError: string | null;
  market: MarketSummary | null;
  interests: string[];
  stats: Stats;
  rejects: RejectCount[];
  /** Distinct titles the title filter dropped, for diagnosis. */
  rejectSamples: string[];
  /** The stored track file's version and keyword counts, for diagnosis. */
  /** Why the last plan generation failed, when it did. */
  planError: string | null;
  /** The run plan's target, when one exists. */
  plan: {
    field: string;
    tracks: { key: string; label: string }[];
    exclusions: string[];
  } | null;
  /** Tracks the current profile actually selects. */
  activeTracks: string[];
  /** Their title keywords, for diagnosis. */
  trackTerms: { key: string; include: string[] }[];
  tracksDebug: {
    version: number;
    tracks: { key: string; includes: number; enabled: boolean }[];
  } | null;
  fields: FieldInfo[];
  boards: number;
  /** Platforms those companies' boards live on, e.g. 3 for six companies. */
  platforms: number;
  discovery: { configured: boolean };
  markets: string[];
  running: boolean;
}

export interface Job {
  id: string;
  source: string;
  company: string;
  title: string;
  url: string;
  locations: string[];
  remote: boolean;
  description?: string;
  postedAt?: string;
  lang: string;
  country: string;
}

export interface ScoredJob extends Job {
  track: string;
  score: number;
  reasons: string[];
  flags: string[];
}

export interface JobsResponse {
  jobs: ScoredJob[];
  total: number;
  postings: number;
}

export interface Decision {
  jobId: string;
  label: Stage;
  company: string;
  title: string;
  at: string;
}

export interface DecisionsResponse {
  decisions: Decision[];
}

export interface TrackCalibration {
  track: string;
  applied: number;
  skipped: number;
  appliedMedian?: number;
  skippedMedian?: number;
}

export interface Preference {
  term: string;
  applied: number;
  skipped: number;
  appliedRate: number;
  baselineRate: number;
}

export interface ConstraintView {
  id: string;
  kind: string;
  value: string | null;
  note: string;
  status: "proposed" | "confirmed" | "rejected";
  text: string;
}

export interface ShadowView {
  n: number;
  labelled: number;
  meanDelta: number;
  agreement: number;
  needed: number;
  solidAt: number;
  comparison: {
    aucLearned: number | null;
    aucBaseline: number | null;
    interval: { low: number; high: number } | null;
    precision: { k: number; learned: number; baseline: number } | null;
  } | null;
}

export interface LearningResponse {
  applied: number;
  skipped: number;
  enoughLabels: boolean;
  tracks: TrackCalibration[];
  suggestedMinScore: number | null;
  preferences: Preference[];
  constraints: ConstraintView[];
  shadow: ShadowView | null;
}

/** Why a search stopped; the page turns this into one sentence. */
export type SearchFailure = "key" | "rate-limit" | "network" | "other";

export interface RunSummary {
  collected: number | null;
  inserted: number | null;
  evaluated: number | null;
  eligible: number | null;
  scored: number | null;
  matches: number | null;
  /** Discovery only: verified boards in the bands, and how many were stored. */
  found: number | null;
  stored: number | null;
  /** Discovery only: how many boards the directory actually gained. */
  added: number | null;
  /** Discovery only: open roles in the field, across the boards found. */
  matchedRoles: number | null;
  /** Search errors; a non-zero count makes the run a failure. */
  errors: number | null;
  /** Wall-clock duration of the run, in seconds. */
  seconds?: number | null;
  /** Adapters the run read, however many postings each returned. */
  sources?: number | null;
  /** The class of search failure, when the run stopped. */
  failure: SearchFailure | null;
}

export interface RunDone {
  code: number | null;
  transcript?: string;
  summary?: RunSummary | null;
  /** "cancelled" when the user stopped the run; not a failure. */
  error?: string | null;
}

/* ---------- local settings ---------- */

export interface SettingsView {
  provider: "anthropic" | "opencode" | "deepseek" | "openai" | null;
  model: string | null;
  searchProvider: "serper" | "google" | null;
  hasLlmKey: boolean;
  hasSearchKey: boolean;
  googleCx: string | null;
}

/* ---------- profile changes ---------- */

export interface CvResponse {
  profile: {
    name: string;
    headline: string;
    years: number;
    managementYears: number;
    domains: string[];
    stack: string[];
  };
  characters: number;
}

export interface FieldResponse {
  field: string;
  also?: string[];
}

export interface MarketResponse {
  market: MarketSummary;
}

export interface InterestsResponse {
  interests: string[];
}

export interface DiscoverResponse {
  company: { name: string; source: string };
  boards: number;
  note: string | null;
}
