# The local-first site

The page is a static site. There is no server, no account and no database
outside the browser. Everything the product knows lives in the browser profile
that opened it.

## Run it

```bash
npm install
npm run dev:web      # http://127.0.0.1:5174
npm run build:web    # dist/web
npm run preview:web  # serve the build with the required headers
```

The deployed site is <https://jobpilot.michael-avoyan.workers.dev>. Deployment
is a `v*` tag; see [`DEPLOY.md`](./DEPLOY.md).

The dev and preview servers set `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`. SQLite's OPFS filesystem needs
that isolation. On a static host, copy `src/web/public/_headers` (Netlify,
Cloudflare Pages) or set the same two headers; a host that cannot set them
cannot run this build.

## First open

A three-step wizard explains the product, the setup actions and where the data
lives. It is shown once per browser, including on an existing installation,
and writes `jobpilot.onboarded.v1` to localStorage when finished or skipped.

The setup step follows the key mode. Per-user mode tells the visitor to open
**Settings** and add a key; owner mode says the site already supplies the AI and
search keys. The last step names **Settings → Appearance** and
**Settings → Your data** in both modes.

**Settings → About → Show welcome** opens the wizard again at any time. Clearing
site data also brings it back.

The **What** step is read-only: the target and its tracks come from the run
plan, which the model derives from the CV. There is no selector and no shipped
catalog; a profile without a CV has no target and cannot run. The target is
planned at the start of a run, so a fresh CV has no plan until the first run. A
new CV rewrites the profile, so the scored cards are marked **outdated** until
the next run replaces them.

While a run is in flight the cards dim and the heading says **updating**; the
new answer replaces them when it ends, and a failed run leaves the old ones.

## Diagnostics

The funnel counts, the reject reasons, the plan's tracks and exclusions and the
CV's years line are the owner's diagnostics, not the product. The page asks
`/debug` once per load; the Worker answers true only when `DEBUG_UI` is on and
the caller's address is in `DEBUG_IPS`. See [`PROXY.md`](./PROXY.md).

`./start.sh` (the optional Node page) uses the same gate.

## Companies

The page has no company management, and it does not need one. **Every run
searches before it collects**: `discoverBeforeRun` asks the configured search
provider for company career pages on the eight ATS domains, probes each board and
keeps the ones that have open roles. The model judges each posting later. The plan supplies at most
eight queries, so a run spends eight.

**Settings → Companies** states the result — *"6 companies across 3 platforms"* —
and holds **Find more companies**, which runs the full market sweep on demand:
every city in the market against the eight ATS domains, hundreds of queries, which
is why it is a button and not a side effect of a run. It reports how many
companies it added and how many roles they carry, and the run panel shows its
progress.

Without a plan the automatic path falls back to the catalog's titles and the
full 632-query market sweep (78 cities × eight ATS domains plus one country query
each).

For Israel the run also reads a public company directory
([israelhightech.com/directory](https://www.israelhightech.com/directory/)),
skips names already in the directory, and probes the rest against every platform
that can be addressed by a slug. The site's public anon key is read from its own
bundle on each run; no key is stored in this repository. The list is read in
full every run, so expect several minutes before collection starts.

Owner mode always has a search key. A per-user install without one falls back to
the global RemoteOK feed; the CLI can still build a directory
(`discover-web`, `discover-list`, `discover -- <url>`) and **Import data** brings
it in. Import lives in Settings in both modes, so owner mode has it too.

## Where the data lives

| Data | Place |
|---|---|
| jobs, scores, decisions, boards, constraints | SQLite in OPFS (`/config/jobs.db`) |
| profile, market, run plan | YAML and JSON files in a virtual filesystem mirrored to IndexedDB |
| settings and API keys | `/config/settings.json`, IndexedDB |
| runs, digests, reports | virtual files; visible only through export |
| backups | not files: **Settings → Export data** produces a zip |

`navigator.storage.persist()` is requested at boot, but browsers may still
evict. **Export before clearing site data.** The export contains the database
and the YAML config; it deliberately excludes API keys.

## Starting over

**Settings → Your data → Clear data** deletes everything this browser holds — the
CV, the job history, scores, decisions, notes, keys and settings — after a
confirmation that says so. It removes the OPFS database and config, the IndexedDB mirror, the
onboarding flags and any cached response, then reloads on the welcome screen. It
cannot be undone; **Settings → Export data** first if you want a copy.

## Privacy notice

The page says where the data goes rather than asking for consent to a document
nobody reads. Two places carry it:

- a line under the CV drop zone: the CV stays in the browser, and reading it
  sends the text to the model provider;
- **Privacy notice** in the footer, which opens the same dialog as
  **Settings → About**: what is
  stored locally, the
  two outbound calls and when they happen, that clearing site data deletes
  everything, and — when the build is in owner mode — that the site supplies the
  keys through a proxy and pays for the requests.

The dialog lives in `src/ui/components/Privacy.tsx`; the owner-mode sentence is
rendered only when `settingsOn` is false.

## What runs where

The React UI is unchanged. A worker hosts the engine and answers the same
`/api/*` routes the old server did, so the page code did not need a second
implementation. The browser's `fetch` and `EventSource` are bridged to that
worker in `src/web/bridge.ts`.

## Appearance

**Settings → Appearance** offers **System**, **Light** and **Dark**. The choice
is stored in `localStorage` (`jobpilot.theme.v1`), applied before the first
render, and **System** follows the OS preference while the page is open. The
light palette is a set of CSS variables; no rule is duplicated.

## Settings

One panel, opened from the header, with four sections:

- **Model and search** — per-user keys, saved when a field loses focus; selects
  save on change; the note says **Saving…** then **Saved**, and keys are cleared
  from the field once stored. Owner mode (`IS_SETTINGS_ON=false`) has no fields:
  the Worker supplies the keys.
- **Companies** — the directory's size and the on-demand full sweep.
- **Appearance** — System, Light or Dark.
- **Your data** — export, import, clear — and **About**: the privacy notice and
  the welcome.

## Providers

In per-user mode the page calls providers directly, with the user's own keys.
In owner mode (`IS_SETTINGS_ON=false`) model and search calls go to `/api/llm`
and `/api/search` on the Cloudflare Worker, which adds the owner key; see
[`PROXY.md`](./PROXY.md). The provider list is the same:

- Greenhouse, Lever, Ashby, Comeet, SmartRecruiters, RemoteOK, the company
  directory and its Supabase endpoint: CORS allowed
- Workable's country feed, HiBob, Workday, and the SmartRecruiters, Workable and
  HiBob slug probes: forwarded by the Worker's `/api/ats`, which is allowlisted,
  adds HiBob's tenant header and forwards Workday's POST body
- Serper, Google CSE: CORS allowed
- OpenAI, Anthropic, DeepSeek: CORS allowed; Anthropic needs its
  direct-browser header, which the client sends

Adzuna and Jooble need keys that Settings does not collect, so they are
CLI/self-hosted sources; Adzuna also has no Israeli coverage. There is no
JobPilot application server; the Worker relays model, search and the allowlisted
ATS hosts, and stores nothing.

## Importing a `.env`

Settings → **Import .env** reads the file in the page; nothing is uploaded.
The picker accepts any file, because `.env` has no registered extension and an
extension filter can hide it. If your file manager hides dotfiles, show hidden
files first (Cmd+Shift+. on macOS).
It imports:

- one model key, with the same precedence as the local server: Anthropic,
  OpenCode Go, DeepSeek, OpenAI
- `LLM_MODEL`
- search: Serper, or Google with both `GOOGLE_API_KEY` and `GOOGLE_CSE_ID`

Other names are reported and ignored. `BRAVE_API_KEY` and the Adzuna keys are
among them: those providers are not available from a browser origin. If several
model keys are present, the highest-precedence one is used and the others are
named in the note.

The values are stored in this browser, like keys typed by hand.

## Moving an existing installation

Zip the contents of `config/` — `jobs.db`, `profile.yaml`, `market.yaml`,
`run-plan.json` — and use **Import data** in Settings. The import replaces the
browser database and config; API keys are not included and must be entered
again.

## What is gone, on purpose

- the daily scheduler and the agent: a closed tab runs nothing
- the CLI: the page is the interface
- server-side backups: export is the backup

## Limits

- clearing site data deletes everything
- browser quota and eviction vary; keep an export
- API keys are readable by any script on the origin; the site loads no
  third-party scripts, but an XSS would expose them
- no cross-device sync
