import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hardFilter } from "../src/engine/filter/rules.ts";
import {
  fieldsWithTracks,
  loadTracks,
  tracksForField,
} from "../src/engine/config.ts";
import type { Market, Profile, Track } from "../src/engine/config.ts";
import type { Job } from "../src/engine/types.ts";
import { configDir, setConfigDir, templatesDir } from "../src/engine/util.ts";

/** The corpus runs against the shipped tracks, not a copy that can drift. */
const dir = mkdtempSync(join(tmpdir(), "jobpilot-fields-"));
writeFileSync(join(dir, "tracks.yaml"), readFileSync(join(templatesDir(), "tracks.yaml"), "utf8"));
const before = configDir();
setConfigDir(dir);
const tracks = loadTracks();
const productTracks = tracksForField(tracks, "product");
setConfigDir(before);
rmSync(dir, { recursive: true, force: true });

const profile: Profile = {
  name: "Test",
  country: "IL",
  field: "product",
  experience: { total_years: 12, management_years: 4, max_team_size: 8 },
  domains: [],
  stack: [],
  ai_practice: [],
  people_management: [],
  comp_floor: null,
  authorization_must_pass: false,
  locations: {
    allowed: ["Tel Aviv"],
    regions: [],
    remote_ok: true,
    hybrid_ok: true,
    onsite_only_ok: false,
  },
};

const market: Market = {
  country: "IL",
  currency: "ILS",
  comp_period: "month",
  sources: {},
  clearance_patterns: [],
  exclude_title_patterns: ["\\bintern\\b", "\\bjunior\\b", "\\bstudent\\b"],
  city_aliases: {},
  currency_markers: { ILS: ["₪"] },
  country_names: ["Israel"],
  remote_deny_regions: [],
};

function job(title: string): Job {
  return {
    id: title.toLowerCase().replace(/\s+/g, "-"),
    source: "test",
    company: "Acme",
    title,
    url: "https://example.com/job",
    locations: ["Tel Aviv"],
    remote: false,
    description: "A role.",
    lang: "en",
    country: "IL",
  };
}

function track(key: string): Track {
  const found = productTracks.find((entry) => entry.key === key);
  assert.ok(found, `missing track ${key}`);
  return found;
}

const CASES: [string, string, string][] = [
  // Product management.
  ["Senior Product Manager", "p_group_pm", "ok"],
  ["Group Product Manager", "p_group_pm", "ok"],
  ["Head of Product", "p_group_pm", "ok"],
  ["Product Lead", "p_group_pm", "ok"],
  ["Product Director", "p_group_pm", "ok"],
  ["Director of Product", "p_group_pm", "ok"],
  ["Project Manager", "p_group_pm", "title_exclude"],
  ["Program Manager", "p_group_pm", "title_exclude"],
  ["Product Marketing Manager", "p_group_pm", "title_exclude"],
  ["Product Owner", "p_group_pm", "title_exclude"],
  ["Junior Product Manager", "p_group_pm", "seniority_trap"],
  ["Software Engineer", "p_group_pm", "title_not_in_track"],
  ["Account Executive", "p_group_pm", "title_not_in_track"],
  // Product design.
  ["Senior Product Designer", "p_design", "ok"],
  ["UX Designer", "p_design", "ok"],
  ["UI Designer", "p_design", "ok"],
  ["Interaction Designer", "p_design", "ok"],
  ["Design Lead", "p_design", "ok"],
  ["Design System Lead", "p_design", "ok"],
  ["Graphic Designer", "p_design", "title_exclude"],
  ["Web Designer", "p_design", "title_exclude"],
  ["Brand Designer", "p_design", "title_exclude"],
  ["Motion Designer", "p_design", "title_exclude"],
  ["Visual Designer", "p_design", "title_not_in_track"],
  ["Engineering Manager", "p_design", "title_not_in_track"],
  ["Design Intern", "p_design", "title_not_in_track"],
  // Research.
  ["UX Researcher", "p_research", "ok"],
  ["Senior User Researcher", "p_research", "ok"],
  ["Design Researcher", "p_research", "ok"],
  ["Research Lead", "p_research", "ok"],
  ["UX Research Manager", "p_research", "ok"],
  ["Market Research Analyst", "p_research", "title_exclude"],
  ["Clinical Research Coordinator", "p_research", "title_exclude"],
  ["Data Scientist", "p_research", "title_not_in_track"],
  ["Research Assistant", "p_research", "title_not_in_track"],
  ["Sales Development Representative", "p_research", "title_not_in_track"],
];

test("the shipped Product & Design tracks hold their titles", () => {
  assert.equal(productTracks.length, 3, "three product tracks ship");

  for (const [title, key, expected] of CASES) {
    const verdict = hardFilter(job(title), track(key), profile, market);
    if (expected === "ok") {
      assert.ok(verdict.ok, `${title} should pass ${key}, got ${verdict.reason}`);
    } else {
      assert.equal(verdict.ok, false, `${title} should fail ${key}`);
      assert.match(
        String(verdict.reason),
        new RegExp(`^${expected}`),
        `${title} in ${key} should fail with ${expected}, got ${verdict.reason}`,
      );
    }
  }
});

test("a field never excludes its own tracks", () => {
  const field = { id: "product", label: "Product & Design", excludeTitles: [] as string[], context: "" };
  const shipped = tracksForField(tracks, "product");
  field.excludeTitles = [
    "software engineer", "engineering manager", "account executive",
    "marketing manager", "accountant", "financial analyst", "customer support",
  ];
  for (const entry of shipped) {
    for (const include of entry.title_include) {
      for (const exclude of field.excludeTitles) {
        assert.ok(
          !include.includes(exclude),
          `${entry.key}: include "${include}" contains field exclusion "${exclude}"`,
        );
      }
    }
  }
});

test("only fields with tracks are offered", () => {
  assert.deepEqual(
    fieldsWithTracks(tracks).map((field) => field.id),
    ["it", "product"],
  );
  const onlyTech = tracks.filter((entry) => (entry.field ?? "it") === "it");
  assert.deepEqual(
    fieldsWithTracks(onlyTech).map((field) => field.id),
    ["it"],
  );
});
