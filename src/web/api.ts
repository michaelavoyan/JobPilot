import { basename, extname, join } from "node:path";
import {
  copyFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { parse, stringify } from "yaml";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import {
  clearAllDecisions,
  clearDecision,
  countScored,
  findJobByPrefix,
  getJob,
  isStage,
  listBoards,
  listConstraints,
  listDecisions,
  open,
  proposeConstraints,
  recordDecision,
  rejectSummary,
  rejectTitles,
  setConstraintStatus,
  shadowPairs,
  STAGES,
  stats,
  topScored,
  upsertBoards,
  type Db,
  getMeta,
  setMeta,
} from "../storage/db.ts";
import {
  enabledTracksForFields,
  fieldsForProfile,
  invalidFieldSelection,
  fieldsWithTracks,
  loadMarket,
  loadProfile,
  loadTracks,
} from "../engine/config.ts";
import { fieldsTitleMatcher } from "../engine/filter/title.ts";
import { hardFilter } from "../engine/filter/rules.ts";
import { initConfig } from "../engine/setup.ts";
import { loadPlan, plannedProfile, planRun, savePlan } from "../engine/plan.ts";
import { chat } from "../engine/score/llm.ts";
import { clearLocalData } from "./reset.ts";
import { SOURCES } from "../engine/ingest/index.ts";
import type {
  JobsResponse,
  MarketSummary,
  ProfileSummary,
  RunSummary,
  StateResponse,
} from "../shared/api.ts";
import { detect } from "../engine/discover.ts";
import {
  discoverCompanies,
  discoveryDetail,
  discoveryFailure,
  marketCities,
  parseBands,
  searchConfigured,
} from "../engine/discovery.ts";
import { buildLearning, LEARNING_VERSION } from "../engine/learn.ts";
import { classifyNote, describeConstraint, type ConstraintKind } from "../engine/notes.ts";
import { shadowStats } from "../engine/report.ts";
import { runAll } from "../engine/pipeline.ts";
import { provider } from "../engine/score/llm.ts";
import { extractProfile, readCv } from "../engine/profile/extract.ts";
import { profilePath, renderProfileYaml, writeProfile } from "../engine/profile/write.ts";
import {
  configDir,
  env,
  setLogSink,
  setWarnSink,
  templatesDir,
  today,
} from "../engine/util.ts";
import { loadSettings, saveSettings, settingsView, type Settings } from "./settings.ts";

export interface ApiResponse {
  status: number;
  body: unknown;
}

type Body = Record<string, unknown>;

/** The HTTP API, in a worker, against the same engine and database. */
export class Backend {
  db: Db;
  running = false;

  constructor() {
    // A fresh browser starts from the shipped templates; an existing one keeps
    // whatever the user already changed.
    try {
      initConfig(configDir(), "il");
    } catch {
      // A market that cannot be initialised surfaces when the engine reads it.
    }
    this.db = open();
  }

  async request(url: string, method: string, body: Body = {}): Promise<ApiResponse> {
    const parsed = new URL(url, "http://local");
    const path = parsed.pathname;

    if (path === "/api/state" && method === "GET") return this.state();
    if (path === "/api/reset" && method === "POST") {
      if (this.running) return { status: 409, body: { error: "a run is in progress" } };
      this.db.close();
      await clearLocalData();
      return { status: 200, body: { ok: true } };
    }
    if (path === "/api/jobs" && method === "GET") return this.jobs(parsed);
    if (path === "/api/health" && method === "GET") {
      return { status: 200, body: { ok: true, running: this.running } };
    }
    if (path === "/api/decisions" && method === "GET") {
      return { status: 200, body: { decisions: listDecisions(this.db) } };
    }
    if (path === "/api/learning" && method === "GET") return this.learning();
    if (path === "/api/learning/constraint" && method === "POST") {
      const id = String(body.id ?? "");
      const status = String(body.status ?? "");
      if (status !== "confirmed" && status !== "rejected") {
        return { status: 400, body: { error: "status must be confirmed or rejected" } };
      }
      if (!setConstraintStatus(this.db, id, status)) {
        return { status: 404, body: { error: `no constraint "${id}"` } };
      }
      return { status: 200, body: { ok: true } };
    }
    if (path === "/api/feedback" && method === "POST") return this.feedback(body);
    if (path === "/api/undo" && method === "POST") return this.undo(body);
    if (path === "/api/field" && method === "POST") return this.field(body);
    if (path === "/api/market" && method === "POST") return this.market(body);
    if (path === "/api/interests" && method === "POST") return this.interests(body);
    if (path === "/api/discover" && method === "POST") return this.discover(body);
    if (path === "/api/check" && method === "POST") return this.check(body);
    if (path === "/api/settings" && method === "GET") {
      return { status: 200, body: settingsView(loadSettings()) };
    }
    if (path === "/api/settings" && method === "POST") {
      const current = loadSettings();
      const incoming = body as Settings;
      const next: Settings = { ...current, ...incoming };
      // Changing the provider without a new key would pair the old key with a
      // new provider; drop it and let the page ask for one.
      if (incoming.provider && incoming.provider !== current.provider && !incoming.llmKey) {
        delete next.llmKey;
      }
      if (
        incoming.searchProvider &&
        incoming.searchProvider !== current.searchProvider &&
        !incoming.searchKey
      ) {
        delete next.searchKey;
      }
      saveSettings(next);
      return { status: 200, body: settingsView(next) };
    }

    return { status: 404, body: { error: "not found" } };
  }

  /** A zip of the database and the YAML config; keys are deliberately absent. */
  exportBundle(): Uint8Array {
    const files: Record<string, Uint8Array> = {
      "jobs.db": (this.db as unknown as { export(): Uint8Array }).export(),
      "README.txt": strToU8(
        "JobPilot local data. Import this file in Settings to restore it.\n" +
          "API keys are not included; enter them again after importing.\n",
      ),
    };
    for (const name of ["profile.yaml", "market.yaml", "tracks.yaml"]) {
      const path = `/config/${name}`;
      if (existsSync(path)) files[name] = strToU8(readFileSync(path, "utf8") as string);
    }
    return zipSync(files);
  }

  async importBundle(bytes: Uint8Array): Promise<ApiResponse> {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(bytes);
    } catch {
      return { status: 400, body: { error: "that file is not a JobPilot export" } };
    }
    const database = entries["jobs.db"];
    if (!database) return { status: 400, body: { error: "the export has no jobs.db" } };

    for (const name of ["profile.yaml", "market.yaml", "tracks.yaml"]) {
      const entry = entries[name];
      if (entry) writeFileSync(`/config/${name}`, strFromU8(entry));
    }

    this.db.close();
    const root = await navigator.storage.getDirectory();
    const config = await root.getDirectoryHandle("config", { create: true });
    const file = await config.getFileHandle("jobs.db", { create: true });
    const writable = await file.createWritable();
    await writable.write(database.slice().buffer as ArrayBuffer);
    await writable.close();
    this.db = open();
    return { status: 200, body: { ok: true } };
  }

  async uploadCv(
    name: string,
    bytes: Uint8Array,
    signal?: AbortSignal,
  ): Promise<ApiResponse> {
    if (this.running) return { status: 409, body: { error: "a run is in progress" } };
    const stop = () => {
      if (signal?.aborted) throw new DOMException("stopped by the user", "AbortError");
    };
    const isStop = (error: unknown) =>
      (error as Error).name === "AbortError" || (error as Error).message === "stopped";
    const ext = extname(name).toLowerCase() || ".pdf";
    if (!bytes.length) return { status: 400, body: { error: "the file is empty" } };

    const temp = join(tmpdir(), `jobpilot-cv-${Date.now()}${ext}`);
    writeFileSync(temp, bytes);
    try {
      const text = await readCv(temp);
      const extracted = await extractProfile(text, signal);
      const target = profilePath();
      const existed = existsSync(target);
      const generated = parse(
        renderProfileYaml(extracted, basename(name), today()),
      ) as Record<string, unknown>;

      // A CV cannot express preferences; keep what the user already chose.
      if (existed) {
        const previous = parse(readFileSync(target, "utf8")) as Record<string, unknown>;
        for (const key of [
            "locations",
            "comp_floor",
            "interests",
            "authorization_must_pass",
            "field",
            "also_fields",
          ]) {
          if (previous[key] !== undefined) generated[key] = previous[key];
        }
      }

      stop();
      const header =
        `# Generated by JobPilot from ${basename(name)} on ${today()}.\n` +
        "# Preferences (field, locations, comp_floor, interests) are preserved across uploads.\n";
      const previousText = existed ? readFileSync(target, "utf8") : null;
      writeProfile(header + stringify(generated, { lineWidth: 0 }), { force: true });

      try {
        stop();
        const profile = loadProfile();
        const market = loadMarket();
        const plan = await planRun(
          profile,
          market,
          {
            sources: SOURCES.map((source) => source.name),
            countries: [market.country],
          },
          (system, user, maxTokens, options) => chat(system, user, maxTokens, { ...options, signal }),
        );
        stop();
        savePlan(plan);
        setMeta(this.db, "plan.error", "");
      } catch (error) {
        // A stop must leave the previous CV and plan exactly as they were: the
        // profile may already be on disk, so put it back before returning.
        if (isStop(error)) {
          if (previousText !== null) writeProfile(previousText, { force: true });
          else rmSync(target, { force: true });
          throw error;
        }
        /* a plan failure keeps the new CV; the run will try again */
      }

      return {
        status: 200,
        body: {
          profile: {
            name: extracted.name,
            headline: extracted.headline ?? "",
            years: extracted.experience.total_years,
            managementYears: extracted.experience.management_years,
            domains: extracted.domains,
            stack: extracted.stack.slice(0, 12),
          },
          characters: text.length,
        },
      };
    } catch (error) {
      if (isStop(error)) return { status: 499, body: { error: "stopped" } };
      return { status: 400, body: { error: (error as Error).message } };
    } finally {
      rmSync(temp, { force: true });
    }
  }

  /** The run in flight, so a cancel message can stop it between stages. */
  private active: AbortController | null = null;

  cancel(): void {
    this.active?.abort(new DOMException("stopped by the user", "AbortError"));
  }

  async run(url: string, emit: (event: "log" | "done", data: unknown) => void): Promise<void> {
    if (this.running) {
      emit("done", { code: 1, summary: null, error: "a run is already in progress" });
      return;
    }
    this.running = true;
    this.active = new AbortController();
    setLogSink((text) => emit("log", { text: text + "\n" }));
    setWarnSink((text) => emit("log", { text: text + "\n" }));

    const parsed = new URL(url, "http://local");
    const action = parsed.searchParams.get("action") ?? "";

    try {
      if (action === "run") {
        const result = await runAll(this.db, { signal: this.active?.signal });
        emit("done", {
          code: 0,
          summary: {
            collected: result.collected,
            inserted: result.inserted,
            evaluated: result.evaluated,
            eligible: result.eligible,
            scored: result.scored,
            matches: result.matches,
            found: null,
            stored: null,
            added: null,
            matchedRoles: null,
            errors: null,
            failure: null,
          } satisfies RunSummary,
        });
        return;
      }

      if (action === "discover-web") {
        if (!searchConfigured()) {
          emit("log", { text: "no search provider configured\n" });
          emit("done", { code: 1, summary: null });
          return;
        }
        const bands = parseBands(parsed.searchParams.get("bands") ?? "1-20,21-100");
        const market = loadMarket();

        // Boards are accepted for the roles they have in the profile's field;
        // a page without a profile falls back to counting every role.
        let titles: ((title: string) => boolean) | undefined;
        try {
          const profile = loadProfile();
          titles = fieldsTitleMatcher(fieldsForProfile(profile), loadTracks(), market);
        } catch {
          titles = undefined;
        }

        const result = await discoverCompanies({
          market,
          cities: marketCities(market),
          bands,
          titles,
        });
        const before = listBoards(this.db).length;
        const stored = upsertBoards(
          this.db,
          result.boards.map((board) => ({
            ats: board.ats,
            ident: board.slug ?? board.uid!,
            token: board.token,
            name: board.name,
            openRoles: board.openRoles,
          })),
        );
        const added = listBoards(this.db).length - before;
        const detail = discoveryDetail(result, stored, added);
        const failure = discoveryFailure(result.errors);
        if (failure) emit("log", { text: failure + "\n" });
        emit("done", {
          code: failure ? 1 : 0,
          summary: {
            collected: null,
            inserted: null,
            evaluated: null,
            eligible: null,
            scored: null,
            matches: null,
            ...detail,
          } satisfies RunSummary,
        });
        return;
      }

      emit("done", { code: 1, summary: null, error: `unknown action "${action}"` });
    } catch (error) {
      // A stop is not a failure: the page distinguishes the two.
      const cancelled = this.active?.signal.aborted === true;
      const message = cancelled ? "cancelled" : (error as Error).message;
      emit("log", { text: `run ${cancelled ? "stopped" : "failed"}: ${message}\n` });
      emit("done", { code: 1, summary: null, error: message });
    } finally {
      this.running = false;
      this.active = null;
      setLogSink(null);
      setWarnSink(null);
    }
  }

  private state(): ApiResponse {
    let profile: ProfileSummary | null = null;
    let profileError: string | null = null;
    let fields: ReturnType<typeof fieldsWithTracks> = [];
    try {
      fields = fieldsWithTracks(loadTracks());
    } catch {
      // A broken tracks file surfaces in the profile error below.
    }
    try {
      const p = loadProfile();
      const planned = plannedProfile(p);
      const tracks = planned.tracks.filter((track) => track.enabled);
      profile = {
        cvFile: p.cv_file ?? null,
        field: p.field ?? "it",
        alsoFields: p.also_fields ?? [],
        headline: p.headline ?? "",
        years: p.experience.total_years,
        managementYears: p.experience.management_years,
        stack: p.stack.length,
        domains: p.domains.length,
        compFloor: p.comp_floor ?? null,
        locations: p.locations.allowed.length + p.locations.regions.length,
        tracks: tracks.map((track) => ({ key: track.key, label: track.label })),
      };
    } catch (error) {
      profileError = (error as Error).message;
    }

    let market: MarketSummary | null = null;
    try {
      const m = loadMarket();
      market = { country: m.country, currency: m.currency, period: m.comp_period };
    } catch {
      market = null;
    }

    const payload = {
      configDir: configDir(),
      llm: { configured: Boolean(provider()), model: env("LLM_MODEL") ?? null },
      profile,
      profileError,
      market,
      interests: (() => {
        try {
          return loadProfile().interests ?? [];
        } catch {
          return [];
        }
      })(),
      stats: stats(this.db),
      rejects: rejectSummary(this.db, 5),
      rejectSamples: rejectTitles(this.db, "title_not_in_track"),
      planError: getMeta(this.db, "plan.error") ?? null,
      plan: (() => {
        const plan = loadPlan();
        return plan
          ? {
              field: plan.field.label,
              tracks: plan.tracks.map((track) => ({ key: track.key, label: track.label })),
              exclusions: plan.field.excludeTitles,
            }
          : null;
      })(),
      activeTracks: (() => {
        try {
          return plannedProfile(loadProfile()).tracks.map((track) => track.key);
        } catch {
          return [];
        }
      })(),
      trackTerms: (() => {
        try {
          return plannedProfile(loadProfile()).tracks.map((track) => ({
            key: track.key,
            include: track.title_include,
          }));
        } catch {
          return [];
        }
      })(),
      tracksDebug: (() => {
        try {
          const doc = parse(readFileSync(join(configDir(), "tracks.yaml"), "utf8")) as {
            version?: number;
            tracks?: Record<string, { title_include?: string[]; enabled?: boolean }>;
          };
          return {
            version: Number(doc.version ?? 1),
            tracks: Object.entries(doc.tracks ?? {}).map(([key, track]) => ({
              key,
              includes: (track.title_include ?? []).length,
              enabled: track.enabled !== false,
            })),
          };
        } catch {
          return null;
        }
      })(),
      fields,
      boards: listBoards(this.db).length,
      discovery: { configured: searchConfigured() },
      markets: readdirSync(templatesDir())
        .filter((file) => /^market\..+\.yaml$/.test(file))
        .map((file) => file.slice(7, -5)),
      running: this.running,
    } satisfies StateResponse;
    return { status: 200, body: payload };
  }

  private jobs(url: URL): ApiResponse {
    const min = Number(url.searchParams.get("min") ?? 65);
    const limit = Number(url.searchParams.get("limit") ?? 30);
    const threshold = Number.isFinite(min) ? Math.min(100, Math.max(0, min)) : 65;
    const payload = {
      jobs: topScored(this.db, threshold, Number.isFinite(limit) ? Math.min(100, Math.max(1, limit)) : 30),
      total: countScored(this.db, threshold),
      postings: stats(this.db).active,
    } satisfies JobsResponse;
    return { status: 200, body: payload };
  }

  private learning(): ApiResponse {
    let profile;
    try {
      profile = loadProfile();
    } catch {
      profile = undefined;
    }
    const planned = profile ? plannedProfile(profile) : null;
    const learning = buildLearning(
      this.db,
      planned?.profile,
      planned?.tracks,
    );
    const pairs = shadowPairs(this.db, LEARNING_VERSION);
    const labels = listDecisions(this.db);
    const compared = pairs.length
      ? shadowStats(
          pairs.map((pair) => ({
            ...pair,
            label: labels.find((label) => label.jobId === pair.jobId)?.label,
          })),
        )
      : undefined;

    return {
      status: 200,
      body: {
        applied: learning.applied,
        skipped: learning.skipped,
        enoughLabels: learning.enoughLabels,
        tracks: learning.trackCalibration,
        suggestedMinScore: learning.suggestedMinScore ?? null,
        preferences: learning.preferences,
        constraints: listConstraints(this.db).map((constraint) => ({
          id: constraint.id,
          kind: constraint.kind,
          value: constraint.value ?? null,
          note: constraint.note,
          status: constraint.status,
          text: describeConstraint(constraint.kind as ConstraintKind, constraint.value),
        })),
        shadow: compared
          ? {
              n: compared.n,
              labelled: compared.labelled,
              meanDelta: compared.meanDelta,
              agreement: compared.agreement,
              needed: compared.needed,
              solidAt: compared.solidAt,
              comparison: compared.comparison
                ? {
                    aucLearned: compared.comparison.aucLearned ?? null,
                    aucBaseline: compared.comparison.aucBaseline ?? null,
                    interval: compared.comparison.aucCi ?? null,
                    precision: compared.comparison.precision ?? null,
                  }
                : null,
            }
          : null,
      },
    };
  }

  private feedback(body: Body): ApiResponse {
    const id = String(body.jobId ?? "");
    const label = String(body.label ?? "");
    if (!isStage(label)) {
      return { status: 400, body: { error: `label must be one of: ${STAGES.join(", ")}` } };
    }
    const job = getJob(this.db, id) ?? findJobByPrefix(this.db, id);
    if (!job) return { status: 404, body: { error: `no posting for id "${id}"` } };

    const note = body.note ? String(body.note).trim() : "";
    recordDecision(this.db, job.id, label, note || undefined);
    const proposed = note
      ? proposeConstraints(
          this.db,
          classifyNote(note).map((part) => ({
            kind: part.kind,
            value: part.value,
            note,
            jobId: job.id,
          })),
        )
      : 0;

    return {
      status: 200,
      body: { ok: true, job: { id: job.id, title: job.title, company: job.company }, proposed },
    };
  }

  private undo(body: Body): ApiResponse {
    if (body.all === true) {
      return { status: 200, body: { ok: true, cleared: clearAllDecisions(this.db) } };
    }
    const id = String(body.jobId ?? "");
    if (!id) return { status: 400, body: { error: "jobId is required" } };
    clearDecision(this.db, id);
    return { status: 200, body: { ok: true } };
  }

  private field(body: Body): ApiResponse {
    const field = String(body.field ?? "");
    const also = Array.isArray(body.also) ? body.also.map(String) : [];
    const invalid = invalidFieldSelection(field, also);
    if (invalid) return { status: 400, body: { error: invalid } };

    const target = profilePath();
    if (!existsSync(target)) return { status: 400, body: { error: "add your CV first" } };
    const current = parse(readFileSync(target, "utf8")) as Record<string, unknown>;
    current.field = field;
    if (also.length) current.also_fields = also;
    else delete current.also_fields;
    writeFileSync(target, stringify(current, { lineWidth: 0 }), "utf8");
    return { status: 200, body: { field, also } };
  }

  private market(body: Body): ApiResponse {
    if (this.running) return { status: 409, body: { error: "a run is in progress" } };
    const code = String(body.market ?? "");
    if (!/^[a-z]{2}$/.test(code)) {
      return { status: 400, body: { error: "market must be a two-letter code" } };
    }
    const source = join(templatesDir(), `market.${code}.yaml`);
    if (!existsSync(source)) {
      return { status: 400, body: { error: `unknown market "${code}"` } };
    }
    copyFileSync(source, join(configDir(), "market.yaml"));
    const market = loadMarket();
    return {
      status: 200,
      body: { market: { country: market.country, currency: market.currency, period: market.comp_period } },
    };
  }

  private interests(body: Body): ApiResponse {
    if (this.running) return { status: 409, body: { error: "a run is in progress" } };
    const raw = Array.isArray(body.interests)
      ? body.interests
      : String(body.interests ?? "").split(",");
    const interests = raw
      .map((value) => String(value).trim())
      .filter(Boolean)
      .map((value) => value.slice(0, 60))
      .slice(0, 10);

    const target = profilePath();
    if (!existsSync(target)) return { status: 400, body: { error: "add your CV first" } };
    const current = parse(readFileSync(target, "utf8")) as Record<string, unknown>;
    current.interests = interests;
    writeFileSync(target, stringify(current, { lineWidth: 0 }), "utf8");
    return { status: 200, body: { interests } };
  }

  /** Evaluate one title against the current profile's tracks. Diagnostic only. */
  private check(body: Body): ApiResponse {
    const title = String(body.title ?? "").trim();
    if (!title) return { status: 400, body: { error: "title is required" } };

    try {
      const profile = loadProfile();
      const tracks = enabledTracksForFields(loadTracks(), fieldsForProfile(profile));
      const market = loadMarket();
      const job = {
        id: "check",
        source: "check",
        company: "",
        title,
        url: "",
        locations: [],
        remote: false,
        description: "",
        lang: "en" as const,
        country: market.country,
      };
      return {
        status: 200,
        body: {
          results: tracks.map((track) => {
            const verdict = hardFilter(job, track, profile, market);
            return { track: track.key, ok: verdict.ok, reason: verdict.reason ?? null };
          }),
        },
      };
    } catch (error) {
      return { status: 400, body: { error: (error as Error).message } };
    }
  }

  private async discover(body: Body): Promise<ApiResponse> {
    const url = String(body.url ?? "").trim();
    const name = body.name ? String(body.name).trim() : undefined;
    if (!/^https?:\/\//i.test(url)) {
      return { status: 400, body: { error: "a careers page URL is required" } };
    }
    try {
      const found = await detect(url, name);
      const ident = found.company.slug ?? found.company.uid!;
      const existing = listBoards(this.db, false).find(
        (board) => board.ats === found.company.source && board.ident === ident,
      );
      upsertBoards(this.db, [
        {
          ats: found.company.source,
          ident,
          token: found.company.token,
          name: existing?.name ?? found.company.name,
        },
      ]);
      return {
        status: 200,
        body: {
          company: { name: found.company.name, source: found.company.source },
          boards: listBoards(this.db).length,
          note: found.note ?? null,
        },
      };
    } catch (error) {
      return { status: 400, body: { error: (error as Error).message } };
    }
  }
}
