# The React page — architecture and migration record

> **Status:** implemented. The React components live in `src/ui`; the
> local-first site in `src/web` assembles and deploys them. Build, storage and
> hosting are in [`WEB.md`](./WEB.md); this document records the React
> architecture and the migration to it.

The page used to be three plain files — `index.html`, `style.css` and an
886-line `app.js` that manipulated the DOM by hand. It worked. It also grew
streaming output, optimistic updates, a four-step wizard, a hidden-jobs panel
and a learning review, which is a state machine written by hand. This document
says what replaced it, what the replacement costs, and how the swap was done
without a flag day.

---

## 1. What changed

| Before | After |
|---|---|
| plain files, no build | Vite build to `dist/web` |
| DOM built and patched by hand | React components |
| data fetched ad hoc, refreshed by rewriting the page | one query cache with explicit invalidation |
| toast and run state in module variables | two small Zustand stores |
| tests evaluated `app.js` in jsdom | Testing Library against components |

**Goal:** the same product, made maintainable at the point where the page had
become a hand-written state machine.

**Non-goals:** a router, server-side rendering, a component library, theming,
internationalisation, or moving business logic into the browser. At the time
the server owned the data; the later local-first site moved the engine into a
worker (see [`WEB.md`](./WEB.md)). React still only renders and collects input.

---

## 2. Rules

Written into `AGENTS.md` before the first React commit:

- `src/ui/` holds the React components; `src/web/` is the entry and worker,
  built by Vite to `dist/web/`.
- `dist/` is gitignored. CI and the deploy workflow build the site.
- `src/ui/` may import its own files and **types** from `src/shared/`; never
  server or engine code.
- `src/web/` may use the engine and storage; it never imports the server.
- One screen, so no router.

`DECISIONS.md` 12 (“No build step”) now applies to Node code only; decision 26
records the page's build and what would reverse it.

---

## 3. Structure

```
src/
  shared/api.ts            request/response DTOs, imported by both sides
  ui/
    index.html             Vite entry
    main.tsx               QueryClient + <App/>
    App.tsx
    api/client.ts          the only place that calls fetch
    state/
      queries.ts           keys, defaults, invalidation set
      filter.ts            the min fit % both panels agree on
      run.ts               the live run
      results.ts           whether the scored cards predate the current CV
      debug.ts             diagnostics: on only for the owner's address
      theme.ts             appearance: system, light or dark
      privacy.ts           whether the privacy notice is open
      toast.ts             one toast with optional Undo
    hooks/
      useFeedback.ts       optimistic decision, rollback, Undo
      useDecisions.ts      hidden rows, restore, stage change
      useLearning.ts       learning read and constraint writes
      useProfileMutations.ts  CV, field, market, interests, company
      useRunStream.ts      EventSource lifecycle
    components/
      Header.tsx           title, status, the Settings button
      Footer.tsx           copyright, version, Privacy, GitHub/LinkedIn/Medium
      SettingsPanel.tsx    the key fields (autosaved) and .env import
      ResetDialog.tsx      the destructive confirmation
      Privacy.tsx          your-data notice, opened from the CV step and footer
      Toast.tsx
      RunControls.tsx      Find jobs and the live run status
      ProgressPanel.tsx    stage-by-stage panel for a run and a CV read
      SettingsDialog.tsx   keys, data (export/import/clear) and the tour
      wizard/              Cv, Field, Market, Interests
      matches/             Matches, JobCard
      hidden/              HiddenPanel, HiddenRow
      learning/            LearningPanel, ConstraintRow
    styles.css             the stylesheet, unchanged
src/web/                   the worker, browser shims and site entry
dist/web/                  build output, gitignored
vite.web.config.ts
```

---

## 4. Runtime

```
development                         production
────────────                        ──────────
npm run dev:web   :5174             npm run build:web
  worker + HMR                        any static host with COOP/COEP
  browser storage                     dist/web
```

The API shapes did not change: the site maps the same routes to the worker.
The optional local server keeps the HTTP origin guard and SSE contract for the
CLI path; the static root there is `dist/ui`.

---

## 5. State management

The decision is **which state belongs to whom**:

| Kind | Owner | Tool |
|---|---|---|
| server data (jobs, decisions, learning, state) | the database | TanStack Query |
| a live run (SSE) | the session | Zustand |
| the toast | the session | Zustand, one toast by design |
| the minimum score | the view | Zustand, shared by results and learning |
| form input not yet saved | the component | `useState` |

No state is duplicated: the browser caches what the server returns and
invalidates it after a mutation. The database stays the source of truth.

### 5.1 Queries

```ts
keys = {
  state: ["state"],
  jobs: (min) => ["jobs", min],
  decisions: ["decisions"],
  learning: ["learning"],
}
```

Defaults: `staleTime: 0` (the API sends `no-store`), `gcTime: 5 min`,
`retry: 1`, `refetchOnWindowFocus: true`. `state` also polls every 20 seconds,
replacing the old `setInterval`; `jobs` keeps the previous page while a new
threshold loads.

### 5.2 Invalidation

One helper, `invalidateAfterDecision`, names what a decision touches: `jobs`,
`decisions`, `learning`, `state`.

| Mutation | Invalidates |
|---|---|
| feedback, undo, restore all, finished run | all four |
| constraint confirm / reject | `learning` |
| CV, field, market, interests | `state` |
| add company | `state`, `jobs` |

**Optimistic feedback only.** A decision removes the card and prepends the
hidden row before the server answers, offers Undo in the toast, and restores
the snapshot with the server's message on failure. Restoring, interests and
constraints are fast local writes; a spinner is cheaper than a rollback path
that is rarely exercised.

### 5.3 Stores

```ts
// run.ts
{ status: "idle" | "running" | "failed",
  label, summary, kind,
  start(label), log(line), finish(message, summary, bad), fail(message) }

// toast.ts
{ toast: { message, undo?, note?, kind? } | null, show(toast), dismiss() }

// filter.ts
{ min: number, setMin(min) }
```

Selectors keep an SSE log line from re-rendering the job list. Context was
rejected because every event would re-render every consumer; Redux because
there is no time travel, middleware or shared domain state to justify it.

### 5.4 The run stream

```
useRunStream().run(url, label, describe)
  → EventSource
    log  → last non-empty line becomes the status
    done → close, finish(describe(done), summary, code !== 0)
           invalidate jobs, decisions, learning, state
    error → close, report "Connection lost — try again."
  unmount → close
```

The stream is not a query: it has a lifecycle, one consumer and no cache.

### 5.5 Dependencies

Runtime: `react`, `react-dom`, `@tanstack/react-query`, `zustand`. Everything
else is dev-only (Vite, Vitest, Testing Library, Playwright, types).

---

## 6. Components

```
App
├─ Header                 title, CV file name, status pill
├─ main
│  ├─ Wizard
│  │  ├─ CvStep           upload, drag-and-drop, read status
│  │  ├─ FieldStep        read-only plan target and tracks
│  │  ├─ MarketStep       country, currency and period
│  │  ├─ InterestsStep    chips: comma, Enter, blur, backspace
│  │  └─ SearchRun        Find jobs, live status, funnel, progress panel
│  └─ Matches
│     ├─ min fit %, refresh, match hint, near misses
│     ├─ JobCard[]        score, location, reasons, flags, actions
│     ├─ HiddenPanel → HiddenRow[]   search, stage, restore
│     └─ LearningPanel → ConstraintRow[]
├─ Footer                 copyright, GitHub and LinkedIn
└─ Toast                  one, with Undo and an optional skip note
```

The learning panel sits in the results column. State is read by containers and
passed down; presentational components receive data and callbacks.

---

## 7. Styling

`src/ui/styles.css` is the previous stylesheet, unchanged: about 200 lines with
the design tokens and class names. No CSS-in-JS, Tailwind or component library.
CSS Modules are a reasonable later step if collisions appear; not now.

---

## 8. Testing

| Layer | Runner | Notes |
|---|---|---|
| engine, server, storage | `node:test` | offline; 435 tests |
| components and hooks | Vitest + Testing Library | jsdom; fetch stubbed at `api/client.ts`; 68 tests in 11 files |
| screenshot | Playwright | points at the built page |

The legacy suite was a parity checklist: every one of its 40 assertions was
replaced before `tests/ui.test.ts` was deleted. `npm test` builds the page,
type-checks and runs the Node suite; `npm run test:ui` runs the page's tests.

---

## 9. Build and CI

- `npm run build:web` → `dist/web`.
- `npm test` builds the legacy page first (`pretest`) because the optional API
  tests assert it; the site is built separately by CI and the deploy workflow.
- Required CI job: `npm ci && npm run build:ui && npm run build:web && npm test
  && npm run test:ui`; a browser job runs `npm run test:web`.
- Releases are source releases; the install builds. `dist/` is not committed.
- The size job ignores `dist/`.

Bundle budget: **300 KB** uncompressed; the final build is about 278 KB
(86 KB gzip). Measured along the way: 219 KB (React), 255 (Query), 265, 272,
275.5, 278. The estimate was corrected twice, each time with the number
recorded. Growth after R1 is application code, not dependencies.

---

## 10. The migration

Every phase merged to trunk; both pages shipped behind `UI_IMPL=legacy|react`
until the last one, so `main` stayed usable and releasable throughout.

| Phase | Landed |
|---|---|
| **R0** | Vite, React, the flag, two static roots, shared package, CI build; legacy unchanged and still default |
| **R1** | DTOs, typed client, query cache, header; server payloads annotated with the shared types |
| **R2** | matches, job cards, optimistic decisions with Undo, hidden panel; bundle 265 KB |
| **R3** | the wizard steps; profile writes share one mutation key |
| **R4** | learning panel: gates, Use it, comparison, constraints; shared min-score store |
| **R5** | SSE run stream and Find jobs |
| **R6** | parity, flag removed, legacy page and its tests deleted, screenshot regenerated |

Later, the **Companies** step and **Find more companies** were removed: the URL
contract confused more than it helped, and the directory is data that the CLI
builds. The page now reads whatever boards its database holds; see
[`WEB.md`](./WEB.md).

Two defects were found by running the built page rather than by the suite:

1. **A posting scored in two tracks came back twice.** `scores` is keyed by
   posting and track; `topScored` returned both rows and `countScored` counted
   rows, so the same card appeared twice and the hint disagreed with the list.
   Fixed to one row per posting (best track) and a count of postings, with a
   store test. The legacy page had the same bug; React's duplicate keys made it
   visible.
2. **A JSX text escape rendered literally** (`\u201c` in a constraint note).
   Fixed with the characters themselves; the component test had used a regex
   that matched either way.

The last verification was a real run in Chromium against a copy of the
database, with scoring off: the stream went from the start label to the funnel,
the button came back, and no console errors appeared.

---

## 11. Out of scope

- router or multi-page navigation
- SSR or a hosted deployment
- moving scoring, filtering or any decision into the browser
- a design-system rewrite
- replacing the server API with GraphQL or tRPC

---

## 12. Rollback

There is no flag any more. Rollback is reverting the change; the API, database
and configuration were never part of it.
