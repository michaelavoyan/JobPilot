# JobPilot — architecture rules

These are binding for every change. If a change needs to break one, the rule
changes first, deliberately, in this file.

## Layout

```
src/
  cli.ts        command entry point — the only file at the root of src/
  ui/           React components, hooks and state
  web/          the local-first site: entry, browser storage; builds dist/web
  worker/       the Cloudflare Worker: static assets and the owner-key proxy
  shared/       DTOs used by the server and the page (types only)
  server/       the optional HTTP server and its API
  engine/       everything that decides
  storage/      SQLite and its queries
tests/          the packages, one file per module; the page in tests/react
templates/      config starting points, no personal data
dist/           the built page, gitignored
```

## Responsibilities

**`ui/`** — React components, hooks and state. It renders what the backend
returns and collects input; it holds no business logic. It may import **types**
from `shared/` and nothing else — never server or engine code.

**`web/`** — the local-first site: the entry, the worker and the browser shims.
The worker hosts the engine against browser storage and answers the same
`/api/*` routes; `bridge.ts` maps `fetch` and `EventSource` to it. It builds to
`dist/web`, may import the engine, storage, UI and shared code, and never the
server. SQLite lives in OPFS, config in IndexedDB.

**`worker/`** — the Cloudflare Worker. It serves `dist/web` and, in owner mode,
proxies model and search requests so the keys stay in Worker secrets. It holds
no domain logic: it forwards, it does not filter or score.

**`server/`** — the optional local HTTP server, SSE, static files, request
validation. It may read config and call the engine. It must not contain domain
rules: no filtering, no scoring, no parsing.

**`engine/`** — everything that decides. Pipeline, discovery, ingestion,
enrichment, filtering, scoring, profile extraction, delivery, reporting.

**`storage/`** — the database and its queries. It stores what the engine gives
it and returns rows. It must not contain business rules.

**`cli.ts`** — argument parsing and command dispatch. Thin: it calls the engine
and prints results.

## Allowed dependencies

```
web ──▶ engine ──▶ storage
 │         │
 │         └──▶ engine/types.ts
 ├──▶ ui (components)
 └──▶ shared (types)

server ──▶ engine ──▶ storage        (optional: CLI and HTTP tests)
```

- `engine/` may import `storage/` and `engine/types.ts` freely.
- `storage/` may import `engine/types.ts` and `engine/util.ts` only. It must not
  import enrich, filter, score or anything else with behaviour.
- `server/` may import `engine/` and `storage/`; it is optional.
- `web/` may import `engine/`, `storage/`, `ui/` and `shared/`; never `server/`.
- `ui/` imports only its own files and types from `shared/`; it is never server
  or engine code.
- Nothing imports `server/` or `ui/` except the entry points.

`tests/structure.test.ts` enforces this mechanically. A violation fails the
suite.

## Where new code goes

| Adding | Goes to |
|---|---|
| A new job source | `engine/ingest/<name>.ts`, registered in `engine/ingest/index.ts` |
| A new filter rule | `engine/filter/rules.ts` |
| A new field (beyond hi-tech) | `engine/fields.ts`, one entry |
| A new scoring rule or prompt change | `engine/score/` |
| A new screen or control | `src/ui/components/` and, if it needs data, a route in `src/server/` |
| A request or response shape | `src/shared/api.ts`, imported by both sides |
| A new table or query | `src/storage/db.ts` |
| A new command | `src/cli.ts` plus a script in `package.json` |

## Conventions

- Node code runs directly on Node: no build step, no bundler, no transpiler.
  The page is the exception: React + Vite, built to `dist/web` and gitignored.
  The optional local server still builds its standalone page to `dist/ui`;
  `./start.sh` does that and refuses to start without it.
- Dependencies stay few. A new dependency needs a reason in the PR.
- `config/`, `.env`, `runs/` and `out/` are gitignored. Nothing personal ships.
- Every post starts at the directory in the database, never a file in the repo.
- Tests are offline by default: no network, no model calls.

## Public content

The repository is public. Never put a real employer or customer name in
documentation, screenshots, examples, tests, commit messages or pull-request
text. Use **Example Name** and **example name**. Integration providers (ATS
platforms, search and model vendors) are named only where a document cannot be
accurate without them.

## Branching and delivery (trunk-based)

`main` is the trunk. It is always releasable. Work that is not ready to face
users ships dark behind a flag, not on a branch.

- **Short-lived branches.** One branch, one concern, one developer (or one
  developer and their agents). Open the PR the same day; a day is the target,
  two days is the limit. Merge it and delete it.
- **No long-lived branches.** No `develop`, no release branches, no shared
  feature branches. A release is a tag on trunk, published by the `release`
  workflow.
- **Red trunk is reverted first.** Revert the change that broke it, then fix it
  forward in a new PR. Never stack new work on a red trunk.
- **Incomplete work is flagged.** New behaviour ships behind an env or config
  flag (`DISCOVER_ON_RUN`, `SCORE_SAMPLES`, `AGENT_PAUSED` are examples), with
  both paths tested. Remove the flag when the feature stops being optional.
- **Long refactors use branch by abstraction.** Add the seam in trunk, move
  callers, delete the old path — in a sequence of small changes, not one branch
  that lives for weeks.
- **Schema changes are expand/contract.** Add nullable columns and new tables,
  write both paths, migrate, then remove the old shape in a later change. Trunk
  must start against the previous database at every commit.
- **Small PRs.** One concern, roughly 400 changed lines or fewer excluding tests
  and lockfiles. Separate refactoring from behaviour changes.
- **CI is required.** `test` runs on Node 24 and 26. The admin bypass is for an
  emergency, and an emergency is followed by a revert and a note, not by habit.

The full practice, mapped to this repository, is in
[`docs/TRUNK.md`](./docs/TRUNK.md).

## Secrets

- A repository secret exists only when a workflow consumes it. Nothing is
  stored "just in case".
- Jobs that use a secret run on `workflow_dispatch` or `main` only. Never on
  `pull_request` or `pull_request_target`: a fork could read the value.
- Local keys live in `.env`, which is gitignored. `.env.example` carries names
  with empty values.
- Configuration is not a secret. Model names, thresholds and paths stay in
  `.env` or YAML where a maintainer can read them.
- Rotation and incident steps are in [`docs/SECRETS.md`](./docs/SECRETS.md).
