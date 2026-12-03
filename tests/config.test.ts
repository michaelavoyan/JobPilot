import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { configDir, setConfigDir, templatesDir } from "../src/engine/util.ts";
import {
  enabledTracksForField,
  enabledTracksForFields,
  fieldsForProfile,
  invalidFieldSelection,
  loadMarket,
  loadTracks,
  profileHash,
  tracksForField,
} from "../src/engine/config.ts";
import type { Profile, Track } from "../src/engine/config.ts";

function template(name: string): Record<string, unknown> {
  return parse(readFileSync(join(templatesDir(), name), "utf8")) as Record<string, unknown>;
}

test("config dir defaults to <repo>/config", () => {
  assert.equal(configDir(), resolve(import.meta.dirname, "..", "config"));
});

test("setConfigDir resolves relative paths against the working directory", () => {
  const before = configDir();
  setConfigDir("some/other/dir");
  assert.equal(configDir(), resolve(process.cwd(), "some/other/dir"));
  setConfigDir(before);
  assert.equal(configDir(), before);
});

test("templates ship every config file the tool needs", () => {
  const files = readdirSync(templatesDir());
  for (const name of [
    "profile.yaml",
    "tracks.yaml",
    "market.il.yaml",
    "market.us.yaml",
  ]) {
    assert.ok(files.includes(name), `missing template: ${name}`);
  }
});

test("no company file is shipped", () => {
  const files = readdirSync(templatesDir());
  assert.ok(!files.includes("companies.yaml"), "the tenant directory lives in the database");
});

test("every market template declares the required fields", () => {
  const markets = readdirSync(templatesDir()).filter((f) => /^market\..+\.yaml$/.test(f));
  assert.ok(markets.length >= 2);

  for (const file of markets) {
    const m = template(file);
    const code = file.replace(/^market\./, "").replace(/\.yaml$/, "");
    assert.equal(m.country, code.toUpperCase(), `${file}: country must match its name`);
    assert.ok(m.currency, `${file}: currency is required`);
    assert.ok(m.comp_period, `${file}: comp_period is required`);
    assert.ok(
      Object.keys(m.currency_markers as object).length > 0,
      `${file}: currency_markers is required`,
    );
  }
});

test("market templates use the right salary period", () => {
  assert.equal(template("market.il.yaml").comp_period, "month");
  assert.equal(template("market.us.yaml").comp_period, "year");
});

test("every configured regex compiles", () => {
  for (const file of ["market.il.yaml", "market.us.yaml"]) {
    const m = template(file);
    for (const key of ["clearance_patterns", "exclude_title_patterns"]) {
      for (const pattern of (m[key] as string[]) ?? []) {
        assert.doesNotThrow(
          () => new RegExp(pattern, "i"),
          `${file}: bad ${key} pattern "${pattern}"`,
        );
      }
    }
  }
});

test("city aliases are unambiguous enough to be safe as substrings", () => {
  for (const file of ["market.il.yaml", "market.us.yaml"]) {
    const aliases = (template(file).city_aliases ?? {}) as Record<string, string>;
    for (const alias of Object.keys(aliases)) {
      assert.ok(alias.length >= 3, `${file}: alias "${alias}" is too short for substring matching`);
    }
  }
});

// A fresh clone has no config/: init creates it. The suite must still pass.
const hasConfig = existsSync(join(configDir(), "market.yaml"));

test("the active market config is valid", { skip: hasConfig ? false : "no config directory yet" }, () => {
  const market = loadMarket();
  assert.ok(market.country);
  assert.ok(market.currency);
  assert.ok(market.comp_period);
  assert.ok(Object.keys(market.currency_markers).length > 0);
});

/** A disposable config dir holding one tracks file. */
function withTracks(yaml: string, run: () => void) {
  const dir = mkdtempSync(join(tmpdir(), "jobpilot-fields-"));
  const before = configDir();
  writeFileSync(join(dir, "tracks.yaml"), yaml, "utf8");
  setConfigDir(dir);
  try {
    run();
  } finally {
    setConfigDir(before);
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a track without a field belongs to the default field", () => {
  withTracks("tracks:\n  b:\n    label: B\n    title_include: [manager]\n", () => {
    const [track] = loadTracks();
    assert.equal(track.field, "it");
  });
});

test("a track naming an unknown field fails the load", () => {
  withTracks("tracks:\n  b:\n    field: nope\n    label: B\n", () => {
    assert.throws(() => loadTracks(), /unknown field "nope"/);
  });
});

test("selection keeps the tracks of one field and refuses an empty field", () => {
  const tracks: Track[] = [
    {
      key: "b",
      label: "B",
      enabled: true,
      weight: 1,
      order: 1,
      brief: "",
      title_include: ["manager"],
      title_exclude: [],
      field: "it",
    },
    {
      key: "p",
      label: "P",
      enabled: true,
      weight: 1,
      order: 2,
      brief: "",
      title_include: ["product manager"],
      title_exclude: [],
      field: "other",
    },
  ];

  assert.deepEqual(tracksForField(tracks, "it").map((t) => t.key), ["b"]);
  assert.deepEqual(tracksForField(tracks, "other").map((t) => t.key), ["p"]);
  assert.deepEqual(enabledTracksForField(tracks, "it").map((t) => t.key), ["b"]);
  assert.throws(() => enabledTracksForField(tracks, "empty"), /no enabled track for field "empty"/);
});

test("the score hash changes when the field changes", () => {
  const profile = {
    name: "Test",
    country: "IL",
    experience: { total_years: 10, management_years: 2 },
    domains: ["mobile"],
    stack: ["Kotlin"],
    ai_practice: [],
    people_management: [],
    locations: { allowed: ["Tel Aviv"], regions: [], remote_ok: true },
  } as unknown as Profile;

  const tracks: Track[] = [
    {
      key: "b",
      label: "B",
      enabled: true,
      weight: 1,
      order: 1,
      brief: "leads a team",
      title_include: ["manager"],
      title_exclude: [],
      field: "it",
    },
  ];

  const it = profileHash({ ...profile, field: "it" }, tracks);
  const other = profileHash({ ...profile, field: "other" }, tracks);
  assert.notEqual(it, other);
});

test("a profile searches its primary field and its adjacents", () => {
  assert.deepEqual(fieldsForProfile({ field: "product" }), ["product"]);
  assert.deepEqual(
    fieldsForProfile({ field: "product", also_fields: ["sales", "finance"] }),
    ["product", "sales", "finance"],
  );
  assert.deepEqual(
    fieldsForProfile({ field: "product", also_fields: ["product", "sales", "nope"] }),
    ["product", "sales"],
    "the primary and unknown ids are dropped",
  );
  assert.deepEqual(fieldsForProfile({}), ["it"]);
});

test("selection covers every track of every chosen field", () => {
  const tracks: Track[] = [
    { key: "b", label: "B", enabled: true, weight: 1, order: 1, brief: "", title_include: [], title_exclude: [], field: "it" },
    { key: "p", label: "P", enabled: true, weight: 1, order: 2, brief: "", title_include: [], title_exclude: [], field: "product" },
    { key: "s", label: "S", enabled: true, weight: 1, order: 3, brief: "", title_include: [], title_exclude: [], field: "sales" },
  ];
  assert.deepEqual(
    enabledTracksForFields(tracks, ["it", "product"]).map((t) => t.key),
    ["b", "p"],
  );
  assert.deepEqual(enabledTracksForFields(tracks, ["sales"]).map((t) => t.key), ["s"]);
  assert.throws(() => enabledTracksForFields(tracks, ["finance"]), /no enabled track/);
});

test("the field write path validates adjacency", () => {
  assert.equal(invalidFieldSelection("product", []), null);
  assert.equal(invalidFieldSelection("product", ["sales", "finance"]), null);
  assert.match(String(invalidFieldSelection("medicine", [])), /unsupported field/);
  assert.match(String(invalidFieldSelection("product", ["sales", "finance", "it"])), /at most two/);
  assert.match(String(invalidFieldSelection("product", ["product"])), /cannot also be adjacent/);
  assert.match(String(invalidFieldSelection("product", ["sales", "sales"])), /duplicate/);
  assert.match(String(invalidFieldSelection("product", ["nope"])), /unsupported field/);
});

test("the score hash changes when the adjacent fields change", () => {
  const profile = {
    name: "Test",
    country: "IL",
    experience: { total_years: 10, management_years: 2 },
    domains: ["mobile"],
    stack: ["Kotlin"],
    ai_practice: [],
    people_management: [],
    locations: { allowed: ["Tel Aviv"], regions: [], remote_ok: true },
  } as unknown as Profile;
  const tracks: Track[] = [
    { key: "b", label: "B", enabled: true, weight: 1, order: 1, brief: "leads", title_include: [], title_exclude: [], field: "it" },
  ];
  const a = profileHash({ ...profile, field: "product" }, tracks);
  const b = profileHash({ ...profile, field: "product", also_fields: ["sales"] }, tracks);
  assert.notEqual(a, b);
});

test("the score hash changes when a track's title lists change", () => {
  const profile = {
    name: "Test",
    country: "IL",
    experience: { total_years: 10, management_years: 2 },
    domains: [],
    stack: [],
    ai_practice: [],
    people_management: [],
    locations: { allowed: [], regions: [], remote_ok: true },
  } as unknown as Profile;
  const base: Track = {
    key: "b",
    label: "B",
    enabled: true,
    weight: 1,
    order: 1,
    brief: "leads",
    title_include: ["engineering manager"],
    title_exclude: [],
    field: "it",
  };
  const before = profileHash({ ...profile, field: "it" }, [base]);
  const after = profileHash({ ...profile, field: "it" }, [
    { ...base, title_include: ["engineering manager", "מנהל פיתוח"] },
  ]);
  assert.notEqual(before, after, "a new keyword must invalidate stored rejections and scores");
});
