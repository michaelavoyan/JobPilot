import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { availableMarkets, initConfig, mergeTracksConfig } from "../src/engine/setup.ts";
import { templatesDir } from "../src/engine/util.ts";

const freshDir = () => mkdtempSync(join(tmpdir(), "jobpilot-init-"));

test("both markets are available", () => {
  assert.deepEqual(availableMarkets(), ["il", "us"]);
});

test("init creates a profile, tracks and a market", () => {
  const dir = freshDir();
  const result = initConfig(dir, "il");
  assert.deepEqual(result.created.sort(), ["market.yaml", "profile.yaml", "tracks.yaml"]);
  assert.deepEqual(result.kept, []);
  assert.equal(result.market, "il");

  for (const file of ["profile.yaml", "tracks.yaml", "market.yaml"]) {
    assert.ok(existsSync(join(dir, file)), `${file} should exist`);
  }
});

test("init never creates a company file", () => {
  const dir = freshDir();
  initConfig(dir, "il");
  const files = readdirSync(dir);
  assert.ok(!files.some((f) => f.includes("compan")), `unexpected file in ${files.join(", ")}`);
});

test("the chosen market is the one written", () => {
  const dir = freshDir();
  initConfig(dir, "us");
  const contents = readdirSync(dir);
  assert.ok(contents.includes("market.yaml"), "the template is copied under a fixed name");
});

test("init keeps files that already exist", () => {
  const dir = freshDir();
  initConfig(dir, "il");
  const second = initConfig(dir, "il");
  assert.deepEqual(second.created, []);
  assert.deepEqual(second.kept.sort(), ["market.yaml", "profile.yaml", "tracks.yaml"]);
});

test("the profile template does not carry a country", () => {
  const text = readFileSync(join(templatesDir(), "profile.yaml"), "utf8");
  assert.ok(!/^country:/m.test(text), "country belongs to the market, not the CV");
});

test("an unknown market is rejected", () => {
  assert.throws(() => initConfig(freshDir(), "de"), /unknown market "de"/);
});

test("a new field's tracks are added to an existing tracks file", () => {
  const stored = [
    "tracks:",
    "  b:",
    "    field: it",
    "    label: \"Mine, renamed\"",
    "    title_include: [manager]",
    "",
  ].join("\n");
  const template = [
    "tracks:",
    "  b:",
    "    field: it",
    "    label: \"Senior EM\"",
    "    title_include: [manager]",
    "  p_design:",
    "    field: product",
    "    label: \"Product Designer\"",
    "    title_include: [product designer]",
    "",
  ].join("\n");

  const merged = mergeTracksConfig(stored, template);
  assert.ok(merged, "the missing track should be appended");
  const doc = parse(merged) as { tracks: { b: { label: string } } };
  assert.equal(doc.tracks.b.label, "Mine, renamed", "the user's track is untouched");
  assert.match(merged, /p_design:/);
  assert.match(merged, /field: product/);
});

test("an up-to-date tracks file is left alone", () => {
  const text = "tracks:\n  b:\n    label: B\n";
  assert.equal(mergeTracksConfig(text, text), null);
});

test("a track is added before a later top-level key", () => {
  const stored = [
    "tracks:",
    "  b:",
    "    label: B",
    "other:",
    "  keep: true",
    "",
  ].join("\n");
  const template = "tracks:\n  b:\n    label: B\n  p:\n    field: product\n";

  const merged = mergeTracksConfig(stored, template);
  assert.ok(merged);
  const lines = merged.split("\n");
  assert.ok(lines.indexOf("other:") > lines.indexOf("  p:"), "the new track stays inside tracks");
});

test("a version bump adds shipped keywords to tracks the install already has", () => {
  const stored = [
    "tracks:",
    "  b:",
    "    field: it",
    "    label: B",
    "    title_include: [engineering manager, my own title]",
    "",
  ].join("\n");
  const template = [
    "version: 2",
    "tracks:",
    "  b:",
    "    field: it",
    "    label: B",
    "    title_include: [engineering manager, מנהל פיתוח]",
    "",
  ].join("\n");

  const merged = mergeTracksConfig(stored, template);
  assert.ok(merged, "an older version is upgraded");
  const doc = parse(merged) as {
    version: number;
    tracks: { b: { title_include: string[] } };
  };
  assert.equal(doc.version, 2);
  assert.deepEqual(doc.tracks.b.title_include, [
    "engineering manager",
    "my own title",
    "מנהל פיתוח",
  ]);
});

test("an upgraded file is not rewritten on the next boot", () => {
  const template = "version: 2\ntracks:\n  b:\n    title_include: [a]\n";
  const upgraded = mergeTracksConfig("tracks:\n  b:\n    title_include: [a]\n", template);
  assert.ok(upgraded);
  assert.equal(mergeTracksConfig(upgraded, template), null);
});

test("a stale version 3 file still gains a missing keyword", () => {
  const stored = [
    "version: 3",
    "tracks:",
    "  b:",
    "    title_include: [engineering manager]",
    "",
  ].join("\n");
  const template = [
    "version: 3",
    "tracks:",
    "  b:",
    "    title_include: [engineering manager, director]",
    "",
  ].join("\n");

  const merged = mergeTracksConfig(stored, template);
  assert.ok(merged, "the keyword is added even without a version bump");
  assert.match(merged, /director/);
});

test("a version bump refreshes the track brief and label", () => {
  const stored = [
    "version: 3",
    "tracks:",
    "  b:",
    "    label: Old",
    "    brief: old brief",
    "    enabled: false",
    "",
  ].join("\n");
  const template = [
    "version: 4",
    "tracks:",
    "  b:",
    "    label: New",
    "    brief: new brief",
    "    weight: 1",
    "    order: 1",
    "",
  ].join("\n");

  const merged = mergeTracksConfig(stored, template);
  assert.ok(merged);
  const doc = parse(merged) as {
    version: number;
    tracks: { b: { label: string; brief: string; enabled: boolean } };
  };
  assert.equal(doc.version, 4);
  assert.equal(doc.tracks.b.label, "New");
  assert.equal(doc.tracks.b.brief, "new brief");
  assert.equal(doc.tracks.b.enabled, false, "the user's enable choice survives");
});
