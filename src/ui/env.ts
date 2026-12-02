/**
 * A `.env` file is the shape people already have when they used the local
 * server. Import the keys the site can use and say what was ignored.
 */
export type LlmProvider = "anthropic" | "opencode" | "deepseek" | "openai";
export type SearchProvider = "serper" | "google";

export interface EnvImport {
  provider?: LlmProvider;
  llmKey?: string;
  model?: string;
  searchProvider?: SearchProvider;
  searchKey?: string;
  googleCx?: string;
}

export interface EnvImportResult {
  settings: EnvImport;
  used: string[];
  warnings: string[];
}

const PROVIDER_KEYS: [string, LlmProvider][] = [
  ["ANTHROPIC_API_KEY", "anthropic"],
  ["OPENCODE_API_KEY", "opencode"],
  ["DEEPSEEK_API_KEY", "deepseek"],
  ["OPENAI_API_KEY", "openai"],
];

function entries(text: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trim();
    const equals = line.indexOf("=");
    if (equals < 1) continue;
    const key = line.slice(0, equals).trim();
    let value = line.slice(equals + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) found.set(key, value);
  }
  return found;
}

export function parseEnv(text: string): EnvImportResult {
  const found = entries(text);
  const settings: EnvImport = {};
  const used: string[] = [];
  const warnings: string[] = [];
  const known = new Set<string>(["LLM_MODEL", "GOOGLE_CSE_ID", "GOOGLE_API_KEY"]);

  const present = PROVIDER_KEYS.filter(([key]) => found.get(key));
  if (present.length) {
    const [key, provider] = present[0];
    settings.provider = provider;
    settings.llmKey = found.get(key);
    used.push(key);
    known.add(key);
    if (present.length > 1) {
      warnings.push(
        `${present
          .slice(1)
          .map(([name]) => name)
          .join(", ")} ignored; ${key} takes precedence, as in the local server.`,
      );
    }
  }
  for (const [key] of PROVIDER_KEYS) if (found.has(key)) known.add(key);

  const model = found.get("LLM_MODEL");
  if (model) {
    settings.model = model;
    used.push("LLM_MODEL");
  }

  const serper = found.get("SERPER_API_KEY");
  const google = found.get("GOOGLE_API_KEY");
  const cx = found.get("GOOGLE_CSE_ID");
  if (serper) {
    settings.searchProvider = "serper";
    settings.searchKey = serper;
    used.push("SERPER_API_KEY");
    known.add("SERPER_API_KEY");
    if (google) warnings.push("GOOGLE_API_KEY ignored; SERPER_API_KEY takes precedence.");
  } else if (google && cx) {
    settings.searchProvider = "google";
    settings.searchKey = google;
    settings.googleCx = cx;
    used.push("GOOGLE_API_KEY", "GOOGLE_CSE_ID");
  } else if (google) {
    warnings.push("GOOGLE_API_KEY needs GOOGLE_CSE_ID; both were ignored.");
  } else if (cx) {
    warnings.push("GOOGLE_CSE_ID without GOOGLE_API_KEY was ignored.");
  }

  for (const key of found.keys()) {
    if (!known.has(key) && !used.includes(key)) warnings.push(`${key} is not used by the site.`);
  }

  return { settings, used, warnings };
}
