/** The engine reads `process` for env, cwd and platform; the worker supplies it. */
const global = globalThis as unknown as {
  process?: {
    env: Record<string, string | undefined>;
    cwd: () => string;
    platform: string;
    exit: (code?: number) => never;
  };
};

const holder = globalThis as unknown as { __jobpilotEnv?: Record<string, string> };
holder.__jobpilotEnv ??= {};

if (!global.process) {
  global.process = {
    env: {},
    cwd: () => "/",
    platform: "browser",
    exit: (code = 0) => {
      throw new Error(`process.exit(${code})`);
    },
  };
}

export {};
