import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hardFilter } from "../src/engine/filter/rules.ts";
import { fieldsWithTracks, loadTracks, tracksForField } from "../src/engine/config.ts";
import { fieldById } from "../src/engine/fields.ts";
import { fieldTitleMatcher } from "../src/engine/filter/title.ts";
import type { Market, Profile, Track } from "../src/engine/config.ts";
import type { Job } from "../src/engine/types.ts";
import { configDir, setConfigDir, templatesDir } from "../src/engine/util.ts";

/** The corpus runs against the shipped tracks, not a copy that can drift. */
const dir = mkdtempSync(join(tmpdir(), "jobpilot-fields-"));
writeFileSync(join(dir, "tracks.yaml"), readFileSync(join(templatesDir(), "tracks.yaml"), "utf8"));
const before = configDir();
setConfigDir(dir);
const tracks = loadTracks();
setConfigDir(before);
rmSync(dir, { recursive: true, force: true });

const profile: Profile = {
  name: "Test",
  country: "IL",
  field: "it",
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
  exclude_title_patterns: [
    "\\bintern\\b",
    "\\bjunior\\b",
    "\\bstudent\\b",
    "מתמחה",
    "ג'וניור",
  ],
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

function track(field: string, key: string): Track {
  const found = tracksForField(tracks, field).find((entry) => entry.key === key);
  assert.ok(found, `missing track ${key} in ${field}`);
  return found;
}

/** [title, track, expected verdict prefix] */
const CASES: Record<string, [string, string, string][]> = {
  it: [
    ["מנהל פיתוח", "b_senior_em", "ok"],
    ["ראש צוות פיתוח", "b_senior_em", "ok"],
    ["מנהל הנדסה", "b_senior_em", "ok"],
    ["סמנכ\"ל פיתוח", "a_director", "ok"],
    ["מנהל מחקר ופיתוח", "a_director", "ok"],
    ["מוביל AI", "c_ai_lead", "ok"],
    ["ראש צוות ג'וניור", "b_senior_em", "seniority_trap"],
    ["מנהל מוצר", "b_senior_em", "title_not_in_track"],
    ["מנהל מכירות", "b_senior_em", "title_not_in_track"],
    ["מנהל כספים", "b_senior_em", "title_not_in_track"],
    ["Engineering Lead", "b_senior_em", "ok"],
    ["Manager of Engineering", "b_senior_em", "ok"],
    ["Director of Engineering", "a_director", "ok"],
    ["VP R&D", "a_director", "ok"],
    ["Head of AI Engineering", "c_ai_lead", "ok"],
    ["Group Manager", "b_senior_em", "ok"],
    ["Group Engineering Manager", "b_senior_em", "ok"],
    ["Team Leader", "b_senior_em", "ok"],
    ["Software Team Leader", "b_senior_em", "ok"],
    ["R&D Team Lead", "b_senior_em", "ok"],
    ["Tech Lead", "b_senior_em", "ok"],
    ["מנהל צוות", "b_senior_em", "ok"],
  ],
  product: [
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
    ["מנהל מוצר", "p_group_pm", "ok"],
    ["מנהלת מוצר", "p_group_pm", "ok"],
    ["ראש מוצר", "p_group_pm", "ok"],
    ["מנהל קבוצת מוצר", "p_group_pm", "ok"],
    ["מעצב מוצר", "p_design", "ok"],
    ["מעצבת מוצר", "p_design", "ok"],
    ["מעצב UX", "p_design", "ok"],
    ["ראש עיצוב", "p_design", "ok"],
    ["חוקר משתמשים", "p_research", "ok"],
    ["חוקרת UX", "p_research", "ok"],
  ],
  sales: [
    ["Account Executive", "s_ae", "ok"],
    ["Enterprise Account Executive", "s_ae", "ok"],
    ["Account Manager", "s_ae", "ok"],
    ["Sales Executive", "s_ae", "ok"],
    ["Enterprise Sales Manager", "s_ae", "ok"],
    ["Mid-Market Sales Manager", "s_ae", "ok"],
    ["Sales Lead", "s_ae", "ok"],
    ["Sales Development Representative", "s_ae", "title_exclude"],
    ["Customer Success Manager", "s_ae", "title_exclude"],
    ["Accountant", "s_ae", "title_exclude"],
    ["Accounting Manager", "s_ae", "title_exclude"],
    ["Junior Account Executive", "s_ae", "seniority_trap"],
    ["Software Engineer", "s_ae", "title_not_in_track"],
    ["Product Manager", "s_ae", "title_not_in_track"],
    ["Recruiter", "s_ae", "title_not_in_track"],
    ["Sales Engineer", "s_ae", "title_not_in_track"],
    ["Sales Development Representative", "s_sdr", "ok"],
    ["Business Development Representative", "s_sdr", "ok"],
    ["SDR", "s_sdr", "ok"],
    ["BDR", "s_sdr", "ok"],
    ["Lead Generation Specialist", "s_sdr", "ok"],
    ["Business Development Manager", "s_sdr", "title_exclude"],
    ["Partnerships Manager", "s_sdr", "title_exclude"],
    ["Account Executive", "s_sdr", "title_exclude"],
    ["Junior SDR", "s_sdr", "seniority_trap"],
    ["Marketing Manager", "s_sdr", "title_not_in_track"],
    ["Accountant", "s_sdr", "title_not_in_track"],
    ["Customer Success Manager", "s_csm", "ok"],
    ["Client Success Manager", "s_csm", "ok"],
    ["CSM", "s_csm", "ok"],
    ["Onboarding Manager", "s_csm", "ok"],
    ["Renewals Manager", "s_csm", "ok"],
    ["Technical Account Manager", "s_csm", "ok"],
    ["Customer Support Specialist", "s_csm", "title_exclude"],
    ["Technical Support Engineer", "s_csm", "title_exclude"],
    ["Call Center Agent", "s_csm", "title_exclude"],
    ["Junior Customer Success Manager", "s_csm", "seniority_trap"],
    ["Software Engineer", "s_csm", "title_not_in_track"],
    ["Product Manager", "s_csm", "title_not_in_track"],
    ["מנהל מכירות", "s_ae", "ok"],
    ["מנהלת מכירות", "s_ae", "ok"],
    ["נציג מכירות", "s_ae", "ok"],
    ["מכירות ארגוניות", "s_ae", "ok"],
    ["נציג פיתוח עסקי", "s_sdr", "ok"],
    ["אחראי לידים", "s_sdr", "ok"],
    ["מנהל הצלחת לקוח", "s_csm", "ok"],
    ["הצלחת לקוח", "s_csm", "ok"],
    ["מנהל לקוחות", "s_csm", "ok"],
    ["שימור לקוחות", "s_csm", "ok"],
  ],
  finance: [
    ["FP&A Analyst", "f_fpa", "ok"],
    ["Financial Analyst", "f_fpa", "ok"],
    ["Senior Finance Analyst", "f_fpa", "ok"],
    ["FP&A Manager", "f_fpa", "ok"],
    ["Finance Business Partner", "f_fpa", "ok"],
    ["Planning and Analysis Manager", "f_fpa", "ok"],
    ["Sales Finance Analyst", "f_fpa", "ok"],
    ["Financial Advisor", "f_fpa", "title_exclude"],
    ["Investment Analyst", "f_fpa", "title_exclude"],
    ["Credit Analyst", "f_fpa", "title_exclude"],
    ["Junior Financial Analyst", "f_fpa", "seniority_trap"],
    ["Accountant", "f_fpa", "title_not_in_track"],
    ["CFO", "f_fpa", "title_not_in_track"],
    ["Software Engineer", "f_fpa", "title_not_in_track"],
    ["Accountant", "f_accounting", "ok"],
    ["Senior Accountant", "f_accounting", "ok"],
    ["Controller", "f_accounting", "ok"],
    ["Financial Controller", "f_accounting", "ok"],
    ["Bookkeeper", "f_accounting", "ok"],
    ["Accounting Manager", "f_accounting", "ok"],
    ["Chief Accountant", "f_accounting", "ok"],
    ["Document Controller", "f_accounting", "title_exclude"],
    ["Financial Analyst", "f_accounting", "title_not_in_track"],
    ["CFO", "f_accounting", "title_not_in_track"],
    ["Software Engineer", "f_accounting", "title_not_in_track"],
    ["Finance Manager", "f_leadership", "ok"],
    ["Head of Finance", "f_leadership", "ok"],
    ["CFO", "f_leadership", "ok"],
    ["VP Finance", "f_leadership", "ok"],
    ["Finance Director", "f_leadership", "ok"],
    ["Treasurer", "f_leadership", "ok"],
    ["Financial Advisor", "f_leadership", "title_exclude"],
    ["Junior Finance Manager", "f_leadership", "seniority_trap"],
    ["Accountant", "f_leadership", "title_not_in_track"],
    ["FP&A Analyst", "f_leadership", "title_not_in_track"],
    ["Software Engineer", "f_leadership", "title_not_in_track"],
    ["אנליסט פיננסי", "f_fpa", "ok"],
    ["אנליסטית פיננסית", "f_fpa", "ok"],
    ["תכנון פיננסי", "f_fpa", "ok"],
    ["רואה חשבון", "f_accounting", "ok"],
    ["מנהל חשבונות", "f_accounting", "ok"],
    ["בקר חשבונות", "f_accounting", "ok"],
    ["חשבונאי", "f_accounting", "ok"],
    ["מנהל כספים", "f_leadership", "ok"],
    ["מנהלת כספים", "f_leadership", "ok"],
    ["גזבר", "f_leadership", "ok"],
  ],
};

for (const [field, cases] of Object.entries(CASES)) {
  test(`the shipped ${field} tracks hold their titles`, () => {
    assert.equal(tracksForField(tracks, field).length, 3, "three tracks ship");

    for (const [title, key, expected] of cases) {
      const verdict = hardFilter(job(title), track(field, key), { ...profile, field }, market);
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

  test(`the ${field} field never excludes its own tracks`, () => {
    const fieldEntry = fieldById(field);
    assert.ok(fieldEntry);
    for (const entry of tracksForField(tracks, field)) {
      for (const include of entry.title_include) {
        for (const exclude of fieldEntry.excludeTitles) {
          assert.ok(
            !include.includes(exclude),
            `${entry.key}: include "${include}" contains field exclusion "${exclude}"`,
          );
          assert.ok(
            !exclude.includes(include),
            `${entry.key}: exclusion "${exclude}" contains the track include "${include}"`,
          );
        }
      }
    }
  });
}

test("only fields with tracks are offered", () => {
  assert.deepEqual(
    fieldsWithTracks(tracks).map((field) => field.id),
    ["it", "product", "sales", "finance"],
  );
  const onlyTech = tracks.filter((entry) => (entry.field ?? "it") === "it");
  assert.deepEqual(
    fieldsWithTracks(onlyTech).map((field) => field.id),
    ["it"],
  );
});

test("discovery accepts a board for the roles in its field", () => {
  const product = fieldTitleMatcher(
    fieldById("product"),
    tracksForField(tracks, "product"),
    market,
  );
  assert.equal(product("Senior Product Designer"), true);
  assert.equal(product("Software Engineer"), false);
  assert.equal(product("Junior Product Manager"), false, "seniority traps do not count");

  const sales = fieldTitleMatcher(fieldById("sales"), tracksForField(tracks, "sales"), market);
  assert.equal(sales("Account Executive"), true);
  assert.equal(sales("Sales Engineer"), false);

  const finance = fieldTitleMatcher(
    fieldById("finance"),
    tracksForField(tracks, "finance"),
    market,
  );
  assert.equal(finance("Financial Controller"), true);
  assert.equal(finance("Document Controller"), false);
});
