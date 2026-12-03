import marketIl from "../../templates/market.il.yaml?raw";
import marketUs from "../../templates/market.us.yaml?raw";
import profile from "../../templates/profile.yaml?raw";
import tracks from "../../templates/tracks.yaml?raw";
import { configDir } from "../engine/util.ts";
import { mergeTracksConfig } from "../engine/setup.ts";
import { existsSync, readFileSync, writeFileSync } from "./shims/fs.ts";

/** Templates ship as text, so `initConfig` can copy them without a server. */
export function seedTemplates(): void {
  const files: [string, string][] = [
    ["/templates/profile.yaml", profile],
    ["/templates/tracks.yaml", tracks],
    ["/templates/market.il.yaml", marketIl],
    ["/templates/market.us.yaml", marketUs],
  ];
  for (const [path, content] of files) {
    if (!existsSync(path)) writeFileSync(path, content);
  }
}

/**
 * Brings an existing browser's tracks.yaml up to the shipped fields. Additive:
 * a track the user has is never touched.
 */
export function mergeShippedTracks(): void {
  const path = `${configDir()}/tracks.yaml`;
  if (!existsSync(path)) return;
  const stored = readFileSync(path, "utf8") as string;
  const merged = mergeTracksConfig(stored, tracks);
  if (merged) writeFileSync(path, merged);
}
