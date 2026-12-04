import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configDir, setConfigDir, templatesDir } from "../src/engine/util.ts";
import { loadTracks } from "../src/engine/config.ts";
import type { Profile } from "../src/engine/config.ts";
import { deriveTracks, parseTracks, writeTracks } from "../src/engine/tracks.ts";
import { mergeTracksConfig } from "../src/engine/setup.ts";

const profile = {
  name: "Test",
  country: "IL",
  field: "it",
  current_title: "Engineering Manager",
  previous_titles: ["Team Lead", "Software Engineer"],
  experience: { total_years: 19, management_years: 9, max_team_size: 12 },
  domains: ["mobile"],
  stack: ["TypeScript"],
  ai_practice: [],
  people_management: ["12 engineers"],
  languages: { English: "fluent" },
  interests: [],
} as unknown as Profile;

test("a model reply becomes validated tracks", () => {
  const tracks = parseTracks(
    "```json\n" +
      JSON.stringify({
        tracks: [
          {
            key: "em",
            label: "Engineering Manager",
            weight: 9,
            brief: "Leads a team.",
            title_include: ["Engineering Manager", "engineering manager", "Team Lead"],
            title_exclude: ["Junior"],
          },
          { key: "", label: "", title_include: [] },
        ],
      }) +
      "\n```",
  );
  assert.equal(tracks.length, 1, "an unusable track is dropped");
  assert.equal(tracks[0].key, "em");
  assert.equal(tracks[0].weight, 1.5, "weights are clamped");
  assert.deepEqual(tracks[0].title_include, ["engineering manager", "team lead"]);
  assert.deepEqual(tracks[0].title_exclude, ["junior"]);
});

test("a reply without tracks is rejected, not written", () => {
  assert.throws(() => parseTracks("no json here"), /no tracks/);
  assert.throws(() => parseTracks('{"tracks":[]}'), /no usable track/);
});

test("the derivation prompt carries the CV's titles and field", async () => {
  let system = "";
  let user = "";
  const tracks = await deriveTracks(profile, async (s, u) => {
    system = s;
    user = u;
    return {
      text: JSON.stringify({
        tracks: [
          {
            key: "em",
            label: "Engineering Manager",
            title_include: ["engineering manager", "team lead"],
          },
        ],
      }),
      model: "m",
      tokensIn: 1,
      tokensOut: 1,
    };
  });

  assert.equal(tracks[0].key, "em");
  assert.match(system, /No company, product or brand names/);
  const input = JSON.parse(user) as { currentTitle: string; previousTitles: string[] };
  assert.equal(input.currentTitle, "Engineering Manager");
  assert.deepEqual(input.previousTitles, ["Team Lead", "Software Engineer"]);
});

test("writing derived tracks replaces that field and keeps the others", () => {
  const dir = mkdtempSync(join(tmpdir(), "jobpilot-tracks-"));
  writeFileSync(join(dir, "tracks.yaml"), readFileSync(join(templatesDir(), "tracks.yaml"), "utf8"));
  const before = configDir();
  setConfigDir(dir);

  try {
    writeTracks(profile, [
      {
        key: "em",
        label: "Engineering Manager",
        weight: 1,
        brief: "Leads a team.",
        title_include: ["engineering manager"],
        title_exclude: [],
      },
    ]);

    const tracks = loadTracks();
    assert.deepEqual(
      tracks.filter((t) => t.field === "it").map((t) => t.key),
      ["em"],
      "the shipped Hi-Tech tracks are replaced",
    );
    assert.ok(
      tracks.some((t) => t.field === "product"),
      "other fields survive",
    );

    const text = readFileSync(join(dir, "tracks.yaml"), "utf8");
    assert.match(text, /generated: true/);
    assert.equal(mergeTracksConfig(text, readFileSync(join(templatesDir(), "tracks.yaml"), "utf8")), null);
  } finally {
    setConfigDir(before);
    rmSync(dir, { recursive: true, force: true });
  }
});
