import marketIl from "../../templates/market.il.yaml?raw";
import marketUs from "../../templates/market.us.yaml?raw";
import profile from "../../templates/profile.yaml?raw";
import tracks from "../../templates/tracks.yaml?raw";
import { existsSync, writeFileSync } from "./shims/fs.ts";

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
