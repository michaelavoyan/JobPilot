import { existsSync, readFileSync, writeFileSync } from "./shims/fs.ts";
import { envObject } from "../engine/util.ts";

export type LlmProvider = "anthropic" | "opencode" | "deepseek" | "openai";
export type SearchProvider = "serper" | "google";

export interface Settings {
  provider?: LlmProvider;
  llmKey?: string;
  model?: string;
  searchProvider?: SearchProvider;
  searchKey?: string;
  googleCx?: string;
}

const FILE = "/config/settings.json";
const LLM_KEYS = {
  anthropic: "ANTHROPIC_API_KEY",
  opencode: "OPENCODE_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  openai: "OPENAI_API_KEY",
} as const;

export function loadSettings(): Settings {
  try {
    return JSON.parse(readFileSync(FILE, "utf8") as string) as Settings;
  } catch {
    return {};
  }
}

export function applySettings(settings: Settings): void {
  const env = envObject();
  for (const key of Object.values(LLM_KEYS)) delete env[key];
  delete env.LLM_MODEL;
  delete env.SERPER_API_KEY;
  delete env.GOOGLE_API_KEY;
  delete env.GOOGLE_CSE_ID;

  if (settings.provider && settings.llmKey) {
    env[LLM_KEYS[settings.provider]] = settings.llmKey;
  }
  if (settings.model) env.LLM_MODEL = settings.model;

  if (settings.searchProvider === "serper" && settings.searchKey) {
    env.SERPER_API_KEY = settings.searchKey;
  }
  if (settings.searchProvider === "google" && settings.searchKey && settings.googleCx) {
    env.GOOGLE_API_KEY = settings.searchKey;
    env.GOOGLE_CSE_ID = settings.googleCx;
  }
}

export function saveSettings(settings: Settings): void {
  applySettings(settings);
  writeFileSync(FILE, JSON.stringify(settings, null, 2));
}

/** What the page may know: never the key itself. */
export function settingsView(settings: Settings): Record<string, unknown> {
  return {
    provider: settings.provider ?? null,
    model: settings.model ?? null,
    searchProvider: settings.searchProvider ?? null,
    hasLlmKey: Boolean(settings.llmKey),
    hasSearchKey: Boolean(settings.searchKey),
    googleCx: settings.googleCx ?? null,
  };
}
