import { expect, test } from "vitest";
import { parseEnv } from "../../src/ui/env.ts";

test("a .env file is read without the shell's help", () => {
  const result = parseEnv(`
# local settings
export LLM_MODEL="deepseek-chat"
DEEPSEEK_API_KEY='sk-test'
SERPER_API_KEY=serper-test
`);
  expect(result.settings).toEqual({
    provider: "deepseek",
    llmKey: "sk-test",
    model: "deepseek-chat",
    searchProvider: "serper",
    searchKey: "serper-test",
  });
  expect(result.used).toEqual([
    "DEEPSEEK_API_KEY",
    "LLM_MODEL",
    "SERPER_API_KEY",
  ]);
  expect(result.warnings).toEqual([]);
});

test("provider precedence matches the local server", () => {
  const result = parseEnv("OPENAI_API_KEY=o\nANTHROPIC_API_KEY=a\n");
  expect(result.settings.provider).toBe("anthropic");
  expect(result.settings.llmKey).toBe("a");
  expect(result.warnings.join(" ")).toMatch(/OPENAI_API_KEY ignored/);
});

test("Google needs both halves, and Serper wins when both are present", () => {
  const onlyKey = parseEnv("GOOGLE_API_KEY=g\n");
  expect(onlyKey.settings.searchProvider).toBeUndefined();
  expect(onlyKey.warnings.join(" ")).toMatch(/GOOGLE_CSE_ID/);

  const both = parseEnv("GOOGLE_API_KEY=g\nGOOGLE_CSE_ID=c\nSERPER_API_KEY=s\n");
  expect(both.settings.searchProvider).toBe("serper");
  expect(both.settings.searchKey).toBe("s");
  expect(both.warnings.join(" ")).toMatch(/GOOGLE_API_KEY ignored/);
});

test("unknown keys are named, not imported", () => {
  const result = parseEnv("BRAVE_API_KEY=b\nADZUNA_APP_ID=x\n");
  expect(result.settings).toEqual({});
  expect(result.used).toEqual([]);
  expect(result.warnings).toEqual([
    "BRAVE_API_KEY is not used by the site.",
    "ADZUNA_APP_ID is not used by the site.",
  ]);
});
