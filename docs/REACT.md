# React migration — architecture

> **Status:** proposed. Nothing is implemented. `AGENTS.md` says adding a
> framework is an architecture change, not a refactor, so this document is the
> prerequisite, not a head start.

The current page is three plain files — `index.html`, `style.css`, `app.js`
(886 lines) — with no build step. It works. This design says what a React
version buys, what it costs, and how to migrate without a flag day.

---

## 1. What changes, and why

| Today | After |
|---|---|
| plain files, no build | Vite build to `dist/ui` |
| DOM manipulated by hand | React components |
| data fetched ad hoc, refreshed by reloading | one query cache with explicit invalidation |
| toast/run state kept in module variables | two small stores |
| tests evaluate `app.js` in jsdom | Testing Library against components |

**Goal:** keep the product identical and make the UI maintainable at the point
where `app.js` has become a state machine written by hand.

**Non-goals:** a router, server-side rendering, a component library, theming,
internationalisation, or moving business logic into the browser. The server
stays authoritative; React only renders and collects input.

---

## 2. The architecture change

`AGENTS.md` currently says:

> `ui/` — … It has no build step and no bundler: it is plain files loaded by
> the browser. Adding a framework is an architecture change, not a refactor.

This migration reverses that sentence. The replacement rule, to be written
before the first React commit:

- `src/ui/` is a React + TypeScript app built by Vite to `dist/ui/`.
- `dist/` is gitignored. `./start.sh` builds when the output is missing or
  older than `src/ui/`.
- `src/ui/` may import **types** from `src/shared/` and nothing else. It never
  imports server or engine code.
- The server serves `dist/ui/`; it still holds no domain rules.

`DECISIONS.md` 12 (“No build step”) is marked reversed, with the condition that
made it wrong: the page grew into a state machine with streaming, optimistic
updates, six wizards steps and a review panel.

---

## 3. Target structure

```
src/
  shared/
    api.ts                 request/response DTOs, types only
  ui/
    index.html
    main.tsx               QueryClient + stores + <App/>
    App.tsx
    api/
      client.ts            typed fetch wrappers, one place
    state/
      queries.ts           keys, options, invalidation sets
      run.ts               Zustand: the SSE run
      toast.ts             Zustand: one toast with optional undo
    hooks/
      useRunStream.ts
      useJobs.ts
      useFeedback.ts
      useLearning.ts
    components/
      Header.tsx
      wizard/ (CvStep, FieldStep, MarketStep, CompaniesStep, InterestsStep)
      matches/ (Matches, JobCard, EmptyState)
      hidden/ (HiddenPanel, HiddenRow)
      learning/ (LearningPanel, ConstraintRow)
      Toast.tsx
    styles.css             the current file, unchanged at first
dist/ui/                   build output, gitignored
vite.config.ts
```

No router: the product is one screen. Deep links would add a dependency and a
state problem the app does not have.

---

## 4. Runtime

```
development                         production (local)
────────────                        ──────────────────
vite dev :5173                      ./start.sh
  proxy /api → :7788                  npm run build:ui
  HMR for components                  node src/server/server.ts :7788
                                      serves dist/ui + /api
```

The API does not change. The origin guard, `no-store` headers and SSE stream
stay exactly as they are; only the static root moves from `src/ui` to
`dist/ui`.

During the migration the server took `UI_IMPL=legacy|react`, with `legacy` the
default until parity. That was the trunk-based way to do it: both
implementations shipped, the flag was removed at R6, and no long-lived branch
was needed.

---

## 5. State management

The important decision is **which state belongs to whom**. Four kinds:

| Kind | Owner | Tool |
|---|---|---|
| server data (jobs, decisions, learning, state) | the database | **TanStack Query** |
| a live run (SSE) | the session | **Zustand** |
| transient UI (toast, currently open panel) | the component tree | Zustand for the toast, local state otherwise |
| form input not yet saved | the component | `useState` |

No state is duplicated: the browser caches what the server returns and
invalidates it after a mutation. The server stays the source of truth.

### 5.1 Server state — TanStack Query

```ts
export const keys = {
  state: ["state"] as const,
  jobs: (min: number) => ["jobs", min] as const,
  decisions: ["decisions"] as const,
  learning: ["learning"] as const,
};
```

| Query | Endpoint | Options |
|---|---|---|
| `state` | `/api/state` | `refetchInterval: 20_000` (replaces the timer) |
| `jobs(min)` | `/api/jobs?min=` | `staleTime: 0`, `placeholderData: keepPrevious` |
| `decisions` | `/api/decisions` | `staleTime: 0` |
| `learning` | `/api/learning` | `enabled: labels > 0` |

Defaults: `staleTime: 0`, `gcTime: 5 * 60_000`, `retry: 1`,
`refetchOnWindowFocus: true`. The server sends `cache-control: no-store`, so a
cache that survives a minute would be a lie.

### 5.2 Mutations and invalidation

| Mutation | Endpoint | Invalidates |
|---|---|---|
| feedback (applied / skipped / stage) | `POST /api/feedback` | `jobs`, `decisions`, `learning`, `state` |
| undo one | `POST /api/undo {jobId}` | same |
| undo all | `POST /api/undo {all:true}` | same |
| constraint confirm / reject | `POST /api/learning/constraint` | `learning` |
| interests / field / market | `POST /api/{interests,field,market}` | `state` |
| add company / discover | `POST /api/discover` | `state`, `jobs` |
| CV upload | `POST /api/cv` | `state` |

The invalidation sets live in `state/queries.ts`, not scattered through
components — one place to review when a route changes.

**Optimistic feedback.** A decision hides the card immediately:

1. remove the job from `jobs(min)` and prepend it to `decisions`
2. show the toast with Undo
3. on error, restore the snapshot, drop the toast, show the failure message

The snapshot is the previous query data; no manual bookkeeping. Undo is the
same mutation in reverse.

**No optimistic updates elsewhere.** Restoring, interests and constraints are
fast local writes; a spinner is cheaper than a rollback path that is rarely
exercised.

### 5.3 Session state — Zustand

Two tiny stores, not one big one:

```ts
// run.ts — written by the SSE hook, read by the button and status line
{ status: "idle" | "running" | "failed",
  label: string,
  summary: RunSummary | null,
  start(action, label), log(line), finish(summary), fail(message) }

// toast.ts — one toast by design
{ toast: { message, undo?: () => void, kind?: "bad" } | null,
  show(toast), dismiss() }
```

Selectors (`useRunStore(s => s.status)`) keep a log line from re-rendering the
job list. Zustand is chosen over Context because the run writes a status update
per SSE event, and Context would re-render every consumer on each one. It is
chosen over Redux because there is no time travel, no middleware and no shared
domain state to justify the boilerplate.

### 5.4 Component state

Local `useState` for: minimum score, hidden search text, company URL field,
interest input, CV upload progress. These never need to survive a remount and
never need to be read elsewhere.

The minimum score is the one candidate for the URL (`?min=75`), so a reload
keeps it. That is a `useSearchParams`-style helper without a router; optional
and deferred.

### 5.5 The run stream

```
useRunStream()
  start(action, label)
    → run.start()
    → EventSource(`/api/run?action=…`)
      log  → run.log
      done → close, run.finish(summary)
             invalidate jobs, state, decisions, learning
  error → close, run.fail, toast
  unmount → close
```

EventSource is not a query: it has a lifecycle, a single consumer and no cache.
Keeping it in a hook that writes to the run store is simpler than modelling it
as a retrying query.

### 5.6 Why this combination

| Alternative | Why not |
|---|---|
| Redux Toolkit | one screen, four queries, two stores; the boilerplate buys nothing here |
| Context only | SSE log updates re-render the tree; selectors solve that for free |
| Query only | run lifecycle and toast are not server state |
| Zustand only | hand-written cache, invalidation and dedupe — rebuilding Query badly |

Dependencies added: `react`, `react-dom`, `@tanstack/react-query`, `zustand`.
That is the whole runtime budget; everything else is dev-only.

---

## 6. Shared types

`src/shared/api.ts` holds the DTOs the server already returns:

```ts
export interface Job { id; company; title; url; locations; remote; score;
                       track; reasons; flags }
export interface StateResponse { profile; market; stats; boards; fields; … }
export interface LearningResponse { applied; skipped; enoughLabels; tracks;
                                    preferences; constraints; shadow }
```

Server and UI both import them; the structure test allows `ui → shared` for
types only and `server → shared` normally. This removes the current situation
where the UI trusts shapes that no type checks.

---

## 7. Components

```
App
├─ Header (title, CV subtitle, status pills)
├─ Wizard
│  ├─ CvStep            upload, status, preserved-preferences note
│  ├─ FieldStep         one supported field, locked
│  ├─ MarketStep        country select
│  ├─ CompaniesStep     URL + Add, directory size, discover-web button
│  └─ InterestsStep     chips, comma input, backspace, blur
├─ Matches
│  ├─ MatchesHeader     min score, hidden count, refresh
│  ├─ JobCard[]         score, company, location, reasons, flags, actions
│  └─ EmptyState        no companies / no matches / server down
├─ HiddenPanel          search, stage select, restore, restore all
├─ LearningPanel        counts, bar + Use it, comparison, constraints
└─ Toast                one, with optional Undo / note
```

Each component receives data and callbacks; only containers call hooks. The
presentational components are the ones worth snapshot tests.

---

## 8. Styling

`style.css` is copied unchanged into the React app. No CSS-in-JS, no Tailwind,
no component library: the current stylesheet is 200 lines and already defines
the design system. Class names stay, so a visual diff is meaningful during
migration.

Later, CSS Modules are a reasonable step if collisions appear; not now.

---

## 9. Testing

| Layer | Runner | Notes |
|---|---|---|
| engine, server, storage | `node:test` (unchanged) | offline |
| components and hooks | **Vitest + Testing Library** | jsdom, fetch stubbed at `api/client.ts` |
| end-to-end screenshot | Playwright (existing script) | points at the built app |

`npm test` keeps running the compiler and the Node suite; `npm run test:ui`
runs Vitest. CI runs both in the required job.

The existing `tests/ui.test.ts` is a parity checklist, not a throwaway: every
behaviour it asserts gets a React equivalent before the legacy page is deleted.

---

## 10. Build, CI/CD

- `npm run build:ui` → `dist/ui` (Vite).
- `start.sh` builds if `dist/ui` is missing or older than `src/ui`.
- `.gitignore` adds `dist/`.
- CI required job: `npm ci && npm run build:ui && npm test && npm run test:ui`.
- Release workflow unchanged: source release; the user's install builds.
- Screenshot workflow: build first, then capture.
- Size job ignores `dist/` (not committed).

Bundle budget: **300 KB** uncompressed. Measured: 219 KB (React only), 255 KB
(R1, Query), 265 KB (R2), 272 KB (R3), 275.5 KB (R4, learning panel). The first
two estimates were guesses and were corrected twice, each time with the number
recorded. Growth since R1 is application code, not dependencies. Far above 300
means a wrong import.

---

## 11. Migration phases

Each phase merged to trunk behind `UI_IMPL`, so the app was usable throughout.

| Phase | Deliverable | Effort |
|---|---|---|
| **R0** | AGENTS/DECISIONS change, Vite scaffold, build, server flag, CI build | 1 d |
| **R1** | providers, typed client, `shared/api.ts`, query keys | 1 d |
| **R2** | Matches + JobCard + feedback/undo + toast + hidden panel | 2 d |
| **R3** | Wizard: CV, field, market, companies, interests | 1–2 d |
| **R4** | Learning panel: gates, constraints, Use it | 1 d |
| **R5** | Run stream hook and status | 1 d |
| **R6** | parity tests, delete `app.js`, remove flag, screenshot, docs | 1 d |

**~8–10 working days.** R2 is the value; R0 is the only irreversible step
because it changes the architecture rules.

---

## 12. Acceptance

The flag was removed when all held:

- every case in `tests/ui.test.ts` has a React equivalent
- the screenshot script produces the same screen from the built app
- `UI_IMPL` has no remaining references
- `src/ui/app.js` and `src/ui/index.html` are deleted
- no API route, response shape or security guard changed
- CI builds the UI in the required job
- `./start.sh` works on a clean clone

---

## 13. Risks and rollback

| Risk | Mitigation |
|---|---|
| build step reverses a deliberate decision | recorded as its own decision, with the condition that changed |
| dual implementations drift | flag defaults to legacy; parity tests must pass before switching |
| bundle or dependency creep | four runtime dependencies, budget stated, review on each addition |
| tests rewritten in a hurry | parity list from the existing suite, not from memory |
| server static changes break security | path guard and origin check stay; tests assert both |
| users must build | `start.sh` builds; release notes say `npm install && npm run build:ui` |

Before R6 rollback was one env var, `UI_IMPL=legacy`. After R6 there is no flag
and no duplication; rollback is reverting the change.

---

## 14. Out of scope

- router, multi-page navigation
- SSR or a hosted deployment
- moving scoring, filtering or any decision into the browser
- a design-system rewrite
- replacing the server API with GraphQL or tRPC
