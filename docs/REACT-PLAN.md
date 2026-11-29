# React transformation plan

Execution plan for [`REACT.md`](./REACT.md). Architecture and rationale live
there; this document is the sequence of changes, each able to merge on its own.

> **Status:** R0–R6 are merged. `UI_IMPL`, `src/ui-legacy/` and `tests/ui.test.ts`
> were removed at R6; the flag references below describe the migration, not the
> current code. Kept as the record of how it was done.

---

## 0. Preconditions

Three decisions must be recorded before the first code commit:

1. **A build step is allowed.** `AGENTS.md`'s “no build step” sentence is
   replaced by the React rule in §2.
2. **`src/shared/` exists** for DTOs, and the structure test learns about it.
3. **`UI_IMPL=legacy|react`** is the migration flag: both UIs run on trunk,
   legacy is the default until parity, and the flag is deleted at R6.

Until those are merged, this plan cannot start.

---

## 1. Invariants

These do not change in any phase:

- the API: same routes, shapes, status codes, `cache-control: no-store`
- the origin guard: loopback host, same-origin, JSON content type
- SSE: `/api/run` emits `log` then `done`; one run at a time
- the server holds no domain rules
- the page stays a single screen; no router
- every test runs offline

---

## 2. Toolchain and dependencies

### Runtime

| Package | Why |
|---|---|
| `react`, `react-dom` | the UI |
| `@tanstack/react-query` | server-state cache, invalidation, mutations |
| `zustand` | the SSE run and the single toast |

Four packages. No router, no CSS framework, no component library, no form
library, no state normaliser.

### Development

| Package | Why |
|---|---|
| `vite`, `@vitejs/plugin-react` | build and dev server |
| `vitest` | UI tests in the existing Node ecosystem |
| `@testing-library/react`, `user-event`, `jest-dom` | component behaviour tests |
| `@types/react`, `@types/react-dom` | types |
| `jsdom` (already present) | DOM |

### Bundle budget

Under **300 KB** uncompressed JS for the app shell. Measured: 219 KB (React),
255 KB (R1), 265 KB (R2), 272 KB (R3), 275.5 KB (R4). The estimate moved twice,
each time with the measurement recorded; the growth since R1 is application
code, not a new dependency.

---

## 3. Paths and the structure test

`tests/structure.test.ts` asserts that `src/ui` contains exactly
`app.js`, `index.html`, `style.css`. That must change in R0.

```
R0–R5                                R6 (final)
─────                                ─────────
src/ui/         React app            src/ui/         React app
src/ui-legacy/  the three old files  (deleted)
src/shared/     DTOs                 src/shared/     DTOs
```

- `git mv src/ui/app.js src/ui-legacy/app.js`, same for `index.html` and
  `style.css`.
- `src/ui/` starts with `index.html`, `main.tsx`, `App.tsx`, `styles.css`
  (a copy of the legacy stylesheet).
- The structure test in R0 allows `ui-legacy` explicitly and asserts the final
  set in R6. The allowance is temporary by design and the test says so.

---

## 4. Build, serve, run

### `vite.config.ts`

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "src/ui",
  plugins: [react()],
  build: {
    outDir: "../../dist/ui",
    emptyOutDir: true,
    sourcemap: true,
    target: "node24",        // the local browser is current; no legacy polyfills
  },
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:7788" },
  },
});
```

### Scripts

```json
{
  "build:ui": "vite build",
  "dev:ui": "vite",
  "dev": "node src/server/server.ts --port 7788",
  "test:ui": "vitest run",
  "typecheck": "tsc -p tsconfig.json && tsc -p tsconfig.ui.json"
}
```

Two terminals during UI work (`npm run dev` and `npm run dev:ui`); no
`concurrently` dependency for a two-process local setup.

### Server

`serveStatic` chooses a root:

```ts
const uiRoot = env("UI_IMPL") === "react" ? join(ROOT, "dist", "ui") : join(ROOT, "src", "ui-legacy");
```

- same traversal guard, now against the chosen root
- `/assets/*` served from `dist/ui/assets` with `cache-control: public, max-age=31536000, immutable`
- `index.html` and all API responses keep `no-store`
- an API 404 stays JSON; an unknown page path stays 404
- `UI_IMPL=react` with no `dist/ui/index.html` fails at startup with
  “run npm run build:ui”, rather than serving a blank page

### `start.sh`

Before starting the server:

```bash
if [ ! -f dist/ui/index.html ] || [ -n "$(find src/ui src/shared -newer dist/ui/index.html -print -quit)" ]; then
  npm run build:ui
fi
```

The check is a timestamp comparison; no watch mode in the released path.

### `.gitignore`

```
dist/
```

---

## 5. TypeScript and test configuration

`tsconfig.json` stays for Node code (`src/engine`, `src/server`,
`src/storage`, `src/shared`, `scripts`, no DOM lib).

`tsconfig.ui.json`:

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "types": ["vite/client"],
    "strict": true,
    "noEmit": true,
    "allowImportingTsExtensions": true
  },
  "include": ["src/ui", "src/shared"]
}
```

`vitest.config.ts`:

```ts
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["tests/react/**/*.test.tsx"],
    setupFiles: ["tests/react/setup.ts"],
    restoreMocks: true,
  },
});
```

`tests/react/setup.ts` imports `@testing-library/jest-dom/vitest`.

---

## 6. The phases

Every phase merges to trunk. `UI_IMPL` defaults to `legacy` until R5; the
React page is opt-in by environment variable and exercised by its tests in CI.

### R0 — toolchain, flag, no rewrite (1 day)

**Files**

- `package.json`, `package-lock.json` — dependencies and scripts
- `vite.config.ts`, `vitest.config.ts`, `tsconfig.ui.json`
- `src/ui/` — scaffold: `index.html`, `main.tsx`, `App.tsx`, `styles.css`
- `src/ui-legacy/` — the three files moved, unchanged
- `src/shared/api.ts` — created empty, filled in R1
- `src/server/server.ts` — `UI_IMPL`, two roots, asset cache header
- `start.sh`, `.gitignore`, `tests/structure.test.ts`
- `AGENTS.md`, `DECISIONS.md` — the rules and the reversal

**Acceptance**

- `UI_IMPL=legacy` renders the current page byte-for-byte
- `UI_IMPL=react` renders a shell with the title and nothing else
- `npm run build:ui` produces `dist/ui`; `./start.sh` builds when stale
- CI required job runs `npm run build:ui`
- all 408 existing tests pass; structure test updated deliberately

**Rollback** — revert the PR; no data or API change.

### R1 — shared types, client, providers, shell (1 day)

**Files**

- `src/shared/api.ts` — `Job`, `StateResponse`, `LearningResponse`,
  `Decision`, `RunSummary`, request bodies
- `src/server/server.ts` — import the shared DTOs where handlers build them
- `src/ui/api/client.ts` — one function per route, typed, JSON errors surface
  `error` from the body
- `src/ui/state/queries.ts` — keys and invalidation sets
- `src/ui/main.tsx` — `QueryClientProvider`
- `src/ui/components/Header.tsx` — title, CV subtitle, status pills from
  `useQuery(keys.state)`

**Code shape**

```ts
// api/client.ts
export async function getJobs(min: number): Promise<JobsResponse> {
  const res = await fetch(`/api/jobs?min=${min}&limit=500`);
  if (!res.ok) throw new ApiError(res.status, await messageOf(res));
  return res.json();
}
```

**Acceptance**

- header shows CV file name, experience line, “Scoring is off” pill
- `state` refetches every 20 s, replacing the old `setInterval`
- client tests: ok, non-ok with body, non-JSON body
- legacy remains default

### R2 — matches, feedback, toast, hidden (2 days)

**Files**

- `components/matches/Matches.tsx`, `JobCard.tsx`, `EmptyState.tsx`
- `components/hidden/HiddenPanel.tsx`, `HiddenRow.tsx`
- `state/toast.ts`
- `hooks/useFeedback.ts`, `hooks/useHidden.ts`
- `components/Toast.tsx`

**Behaviour**

- job card: score, title, company · one location (tooltip holds the rest),
  reasons, flags humanised, apply link, Applied, Skip
- feedback optimistic: remove from `jobs(min)`, prepend to `decisions`, toast
  with Undo; rollback on error with the server message
- skip toast takes an optional note; saving posts feedback again
- hidden: search by company/title/stage, stage select, restore, restore all
  with confirmation
- failures: dead server, unsaved decision, restore failure

**Acceptance** — the 15 legacy tests covering matches, decisions, hidden and
failure notices have React equivalents and pass; count updates after a decision.

### R3 — wizard (1.5 days)

**Files**

- `components/wizard/Wizard.tsx` and one component per step
- `components/wizard/InterestsStep.tsx` — chips, comma commit, backspace, blur
- `hooks/useProfileMutations.ts` — CV, field, market, interests, companies

**Acceptance**

- CV upload: spinner, file name, preserved preferences note
- field locked to the one supported field; market list from `/api/state`
- companies: URL + Add, directory count, empty explanation
- interests: comma turns text into a chip immediately; cap and dedupe kept
- the legacy wizard tests have equivalents. The run controls (Find jobs, Find
  more companies) arrive in R5; a button that cannot run anything yet would be
  worse than one that shows up with its behaviour.

### R4 — learning (1 day)

**Files**

- `components/learning/LearningPanel.tsx`, `ConstraintRow.tsx`
- `hooks/useLearning.ts`

**Acceptance**

- hidden with no decisions and no proposals
- counts + medians only when `enoughLabels`
- suggested threshold with **Use it**, which sets the min and refetches jobs
- comparison gated: “needs 20”, “direction only” at 20–49, interval at 50+
- proposed constraints: Keep / Ignore; confirmed: Remove
- the 7 legacy learning tests have equivalents

### R5 — run stream (1 day)

**Files**

- `state/run.ts`
- `hooks/useRunStream.ts`
- `components/RunControls.tsx`

**Code shape**

```ts
function useRunStream() {
  const { start, log, finish, fail } = useRunStore();
  const queryClient = useQueryClient();

  return useCallback((action: string, label: string) => {
    start(label);
    const es = new EventSource(`/api/run?action=${action}`);
    es.addEventListener("log", (e) => log(JSON.parse(e.data).line));
    es.addEventListener("done", (e) => {
      es.close();
      finish(JSON.parse(e.data));
      for (const key of invalidationForRun) queryClient.invalidateQueries({ queryKey: key });
    });
    es.onerror = () => { es.close(); fail("Connection lost — try again."); };
  }, []);
}
```

**Acceptance**

- Find jobs streams, disables the button, reports the funnel summary on done
- Find more companies appears only when a search provider exists
- with no profile the search button is disabled and says why
- a second run is refused by the server’s `409`, surfaced as a message
- closing the page closes the stream (the server already kills the child)

### R6 — parity, switch, delete legacy (1 day)

**Order**

1. Every case in the old `tests/ui.test.ts` has a React test; the old file is
   deleted in the same PR.
2. `UI_IMPL` defaults to `react`; `legacy` still works for one release.
3. Delete `src/ui-legacy/`, remove `UI_IMPL` and the legacy root from the
   server, update the structure test to
   `["engine", "server", "shared", "storage", "ui"]`.
4. Update `AGENTS.md` layout and dependency table (`ui → shared` types only).
5. Regenerate `docs/screenshot.png` from the built app; update the capture
   script to require `dist/ui`.
6. Update `docs/ENGINE.md`/`SERVER.md` diagrams for `dist/ui`.

**Acceptance** — §12 of `REACT.md`: clean clone, `./start.sh`, no flag, no
legacy files, CI green.

---

## 7. Parity matrix

The existing 40 UI tests, grouped by the phase that must replace them:

| Group | Legacy tests | Phase |
|---|---|---|
| shell and state | 3 | R1 |
| wizard, CV, interests | 10 | R3 |
| matches, cards, apply link | 6 | R2 |
| decisions, undo, stage | 5 | R2 |
| hidden, search, restore all | 6 | R2 |
| learning | 7 | R4 |
| failure notices, safety | 3 | R2 |

The count is the checklist. A phase is done when its group is green in
`tests/react/`, not when the component “looks right”.

---

## 8. State contracts

### Query keys

```ts
["state"]
["jobs", min]
["decisions"]
["learning"]
```

### Invalidation

| Mutation | Invalidates |
|---|---|
| feedback | `jobs`, `decisions`, `learning`, `state` |
| undo / restore all | same |
| constraint status | `learning` |
| interests / field / market / CV | `state` |
| discover | `state`, `jobs` |
| run finished | all four |

### Stores

```ts
useRunStore:  { status, label, summary, error, start, log, finish, fail }
useToastStore:{ toast: { message, kind?, undo? } | null, show, dismiss }
```

No other global state. Anything else is a query or component state.

---

## 9. CI/CD changes

`test.yml` required job:

```yaml
- run: npm ci
- run: npm run build:ui
- run: npm test
- run: npm run test:ui
```

- `size` already ignores build output; `dist/` is not committed.
- `release.yml` is unchanged: source release, the user's install builds.
- `screenshot` needs `npm run build:ui` first; the script fails with that
  message if `dist/ui` is missing.
- no new secret; no deployment.

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| the build step contradicts a recorded decision | R0 changes the rule first, as its own reviewable commit |
| two UIs drift during migration | flag defaults to legacy; parity tests per phase |
| structure test blocks the migration | updated in R0 with an explicit temporary allowance |
| UI tests rewritten from memory | parity matrix derived from the existing 40 tests |
| server static change weakens the origin guard | guard and traversal tests stay; both roots tested |
| users forget to build | `start.sh` builds when `dist` is stale; release notes say so |
| bundle creep | four runtime dependencies; 250 KB budget |

---

## 11. Timeline

| Phase | Effort |
|---|---|
| R0 | 1 day |
| R1 | 1 day |
| R2 | 2 days |
| R3 | 1.5 days |
| R4 | 1 day |
| R5 | 1 day |
| R6 | 1 day |
| **Total** | **~8.5 working days** |

R2 carries almost all user-visible risk; R0 carries all architectural risk.

---

## 12. Definition of done

```
1. ./start.sh on a clean clone serves the React page
2. no UI_IMPL flag, no src/ui-legacy, no app.js
3. every legacy UI behaviour has a React test
4. CI builds and tests the UI in the required job
5. the screenshot is produced from the built app
6. the API, origin guard and SSE contract are unchanged
7. AGENTS.md and DECISIONS.md describe the architecture that exists
```
