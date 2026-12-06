# JobPilot

**Find the jobs worth your time.**

---

JobPilot is an **AI-driven job search**. The model reads your CV, decides what
to search for, scores every posting it finds, and recalibrates itself from the
jobs you apply to and skip.

It reads company career pages directly from **Greenhouse, Lever, Ashby, Comeet,
Workable and HiBob**, plus the global **RemoteOK** feed — public ATS APIs, not
scraped job boards.

You do not configure the search. You upload a CV, and the model derives the
target — the field, the tracks, the titles that belong to another function, the
sources and the queries — then keeps adjusting its judgement as you decide.

Each posting is scored, explained in a sentence, and ready to apply to.

No searching. No scrolling. No LinkedIn.

![JobPilot](docs/screenshot.png)

> **Status: early prototype.** JobPilot is an initial version, built for one
> person and a hi-tech job search. It is deliberately narrow today. The design
> anticipates expanding to more countries, locations, job fields and sources;
> the interface, scoring and behaviour may change as that happens.
>
> **Contributions are very welcome!** Issues, ideas and pull requests.

---

## What it does

**Reads your CV** — your level, your skills, your background.

**Sorts the market** — it discards the wrong level, the wrong place, and anything you cannot take.

**Scores what is left** — a percentage fit, with a reason you can read.

---

## Every decision is the model's

There is no keyword catalog, no field list and no scoring formula to tune. The
model makes every judgement in the product:

- **Reads your CV** — the text becomes a structured profile.
- **Plans the search** — the field, the tracks with their level and domain
  words, the titles that belong to another function, the sources and the
  discovery queries. A second pass audits the exclusions it missed.
- **Judges every posting** — 0–100 against your profile, with the reasons for
  the number, re-scored on every run.
- **Recalibrates itself** — the jobs you apply to and skip, with the scores they
  received, become the scale; a note you confirm becomes a rule.

The code never overrides a judgement. It carries out what the model decided and
enforces only what the model cannot change: the adapters it may use, the schema,
the token and query caps, and the deterministic gates — location, country and
salary floor — that need no judgement. Without an API key nothing is judged:
collection still runs, extraction, planning and scoring do not.

---

## How the search works

```
CV → plan (model) → boards → collect → filter → score (model) → rank
                      ↑                                          │
                   queries                              your decisions
```

Every stage is cheap-to-expensive on purpose: the plan is the one call made
before collection, and postings only reach the model once the free checks have
thrown most of the market away.

### 1. Plan the search

One model call turns your CV into the plan: the field, one to four tracks with
their level and domain words, the titles that belong to another function, the
sources and up to eight discovery queries. A second call audits the exclusions.
The plan is stored as the run's audit record and re-derived on every run and
every CV upload — it is the input to everything below.

### 2. Find the boards — on six ATS platforms

A board is one company's public careers feed. JobPilot knows these platforms and
nothing else:

| Platform | Covers | Read from |
|---|---|---|
| **Greenhouse** | companies' own job boards | the public boards API |
| **Lever** | companies' own job boards | the public postings API |
| **Ashby** | companies' own job boards | the public job-board API |
| **Comeet** | Israeli companies' careers sites | the public search API |
| **Workable** | per-company boards and a country-wide feed | the public API |
| **HiBob** | companies that run their careers page on HiBob | the public careers API |
| **RemoteOK** | a global remote-jobs feed | its API, read whole |

Discovery is a **web search** (Serper, Brave or Google CSE) restricted to the six
ATS domains of those platforms:

```
jobs.lever.co   boards.greenhouse.io   jobs.ashbyhq.com   comeet.com
apply.workable.com   careers.hibob.com
```

Each hit is read from the platform's public API, never scraped from its web
page, and a board is kept only if it carries roles in your tracks. LinkedIn,
Indeed and every other board are out of scope by design.

**The site has no company controls, and it grows its own directory.** Before
collecting, if it has not looked in the last week, it searches for company
career pages in every city of the market with the configured search key — 78
municipal cities and the country, 474 queries — probes each board and keeps every one with roles
in your fields. Owner mode always
has a key; per-user mode needs one. Without a key the site reads RemoteOK only.
A larger directory can still be built with the CLI (commands under *The CLI
agent*) and imported. Every board is verified before it is collected.

### 3. Collect

Each board is fetched from its ATS API, not by scraping its web page. Postings
are normalised — HTML stripped, language detected, locations canonicalised,
salary parsed — and stored by a hash of the description, so a re-listed job
updates instead of duplicating.

A source that fails is reported and skipped; it never takes the run down.

### 4. Filter, before any model call

Each posting is tested against every track in the plan derived from your CV:

| Check | Rejects |
|---|---|
| track tokens | a title without the track's level word, or without its domain or function word — "VP Finance", "Sales Manager" |
| field | titles from another function, as defined by the plan |
| seniority traps | intern, junior, student |
| location | outside your commute radius (when one is set); a remote role must be worldwide or scoped to Israel, not to a foreign city or region |
| clearance | roles that require one you do not hold |

A salary floor rejects only when both sides are known, and never a posting that
quotes OTE or commission: that number is a total, so it is flagged
`commission_heavy` for the scorer instead of dropped.

Every rejection is written down with its reason. The optional CLI's
`npm run eval` reports the top ones, so an over-tight filter is visible rather
than silent.

### 5. Score

Survivors are grouped by track and sent to the model in small batches. The
prompt contains your profile, the track's brief, the market, and — once you
have enough labels — a calibration block derived from your own decisions.

- **Temperature 0**, because scoring is a measurement, not a writing task.
- **`SCORE_SAMPLES=2`** (default 1) scores each posting twice and averages. The model
  disagrees with itself by up to 16 points between identical runs; averaging
  halves that, at twice the cost.
- **A failure never becomes a zero.** If a batch cannot be scored, the posting
  is left unscored and reported, because a fake zero would poison the ranking
  and the labels.

### 6. Rank and deliver

The best score per posting decides its place. Anything at or above your
threshold appears on the page, and the ten points below it stay visible as
**near misses**; applied and skipped postings disappear from every future list. The optional CLI also writes a digest and can push it to Telegram.

### 7. Measure

The optional CLI's `npm run eval -- --field <id>` answers whether the ranking matches your
judgement:

- **precision@10** — of the ten best, how many did you apply to
- **AUC, learned vs baseline** — the same postings scored with and without
  your decisions, with a bootstrap interval
- **per-track precision** — the same number for each track separately

Add `--holdout` and only labels made after the window are measured, so a change
cannot be judged on the data that produced it.

Below 20 labelled pairs no interval is reported; 20–49 is labelled "direction
only". A number that looks like proof from four decisions is worse than no
number.

There is no vector database and no embedding step: the filters do the cheap
sorting and the model reads only what survives. The reason is in
[`docs/DECISIONS.md`](./docs/DECISIONS.md).

---

## It learns you

This is the self-improving part. Mark jobs **Applied** or **Skipped**, and the
next run is scored against what you actually chose: the applied and skipped
postings travel with the prompt, with the scores they received, and the model
places new postings on that scale. Nothing is fine-tuned and no weights change —
the judgement is recalibrated on every run from your own record.

It starts at **five applied and ten skipped**. Below that a handful of clicks is
noise, so the scorer runs on your profile alone — the Learning panel says how
many more it needs. The more you label, the closer the scores get to your
judgement.

If you write a note when you skip something — "too far", "no more adtech" — the
page reads it and proposes a rule. Nothing changes until you confirm it, and
every confirmed rule stays visible so you can remove it.

It does not invent a preference you never expressed, and it never moves your
threshold on its own — the panel offers the suggestion with **Use it**.

<img src="docs/learning.png" width="720" alt="The Learning panel: decision counts, where the bar sits, and proposed or confirmed constraints" />

---

## Getting started

### The site

The product is a static site that keeps your data in the browser: SQLite in
OPFS, config in IndexedDB. There is no account and no JobPilot database server.
Per-user mode keeps keys in the page; owner mode adds only a Worker key proxy.

Live: <https://jobpilot.michael-avoyan.workers.dev>

```bash
git clone https://github.com/michaelavoyan/JobPilot.git
cd JobPilot
npm install
npm run dev:web      # http://127.0.0.1:5174
```

Then, on the page:

The welcome wizard appears once; **Show welcome** in the top-right header brings
it back. Its setup step follows the build: per-user mode points at Settings,
owner mode says the keys are already supplied.

1. **Add your model key** in Settings. It stays in the browser. (Owner-mode deployments hide Settings and use the Worker proxy.)
2. **Drop your CV** — PDF, Word or Markdown.
3. **The target is planned from your CV** — the field, the tracks and the titles that belong to another function.
4. **Choose your country.**
5. **Press Find jobs.**

To publish it, run `npm run build:web` and serve `dist/web` from a host that
can set `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`; `src/web/public/_headers` does
that for Netlify and Cloudflare Pages. The full picture, including export and
import, is in [`docs/WEB.md`](./docs/WEB.md).

To migrate an existing installation, zip the contents of `config/` — `jobs.db`,
`profile.yaml`, `market.yaml`, `run-plan.json` — and use **Import data** in
Settings. API keys are not in the export and must be entered again.

### The local server (optional)

The repository still contains the Node server, CLI, scheduler and agent for
power users and for the engine's tests. They are not part of the site.

```bash
npm run init -- --market il
cp .env.example .env    # paste your AI key here
./start.sh
```

### The CLI agent (optional)

These commands belong to the optional local server, not the site.

```bash
npm run schedule -- install   # decide, collect, score and digest daily at 07:30
npm run agent -- --dry        # show today's plan and why, without acting
npm run health                # scheduler, last run, backups, directory size
npm run backup                # snapshot the database now
npm run boards -- prune --since 24   # disable boards that produced nothing
npm run boards -- revive --all      # put them back
```

The daily run also snapshots the database first and keeps the last seven, so a
mistake costs a day, not a history. On a failed run it exits non-zero and, on
macOS, sends a desktop notification instead of failing quietly into a log.

Set `DISCOVER_ON_RUN=1` in `.env` to let it look for new companies before each
run. Each company is probed once; when the public lists are exhausted the
directory stops growing, which is the honest ceiling of the keyless path.

Grow it by hand at any time:

```bash
npm run discover-list -- --limit 120    # public company lists, no key
npm run discover-web -- --bands "1-20"  # search key required
npm run discover -- <careers-url>       # one company, by its careers page
```

Each adds boards to the database; the next run collects from them.

---

## After you decide

| | |
|---|---|
| **Apply** | Opens the job. Nothing is saved. |
| **✓ Applied** | Saves it and clears it from the list. |
| **✕ Skip** | Hides it from every future list. |

Changed your mind? Press **Undo**, or open **hidden** below the list, search it,
and restore one — or restore everything at once. Both clear the decision from
the metrics; the decision log keeps the record, so a choice can be explained
later even after it is reversed.

Your decisions also calibrate the scorer: from five applied and ten skipped the
Learning panel shows where your bar actually sits and suggests a minimum score.
The suggestion is never applied for you; it is offered with **Use it**.

---

## Private by default

Your CV, jobs and decisions stay in the browser that opened the site: SQLite in
OPFS, settings in IndexedDB. There is no account and no JobPilot database
server.

Two things leave because you asked for them: CV and job text sent to the model
provider that scores it, and discovery queries sent to the search provider. In
owner mode the Cloudflare Worker proxies those requests so the key stays in a
Worker secret; it does not store them. Export is the backup; clearing site data
deletes the rest.

The same statement is in the page: a line under the CV upload, and a **Privacy**
control in the footer that opens the full notice. No checkbox, no account and no
terms to accept; the notice says what leaves and when.

---

## What it will not do

It will not apply for you, will not use LinkedIn, and will not scrape the job
boards. It reads public ATS APIs and the careers pages you point it at.

---

## For contributors

The code is seven packages — `ui`, `web`, `worker`, `shared`, `server`,
`engine`, `storage` — with the rules written down in
[`AGENTS.md`](./AGENTS.md) and enforced by `npm test`.

| Read | For |
|---|---|
| [`AGENTS.md`](./AGENTS.md) | the package rules, and where new code goes |
| [`docs/ENGINE.md`](./docs/ENGINE.md) | diagrams: a run, discovery, the profile path |
| [`docs/FIELDS.md`](./docs/FIELDS.md) | the run plan: target, tracks, filters and limits |
| [`docs/SERVER.md`](./docs/SERVER.md) | diagrams: routes and the live run stream |
| [`docs/STORAGE.md`](./docs/STORAGE.md) | diagrams: the schema and its two key queries |
| [`docs/LEARNING.md`](./docs/LEARNING.md) | how decisions become calibration, and how that is measured |
| [`docs/AGENT.md`](./docs/AGENT.md) | what it would take to become an agent: outcomes, choices, autonomy |
| [`docs/TRUNK.md`](./docs/TRUNK.md) | how changes reach `main`: short-lived branches, flags, expand/contract |
| [`docs/SECRETS.md`](./docs/SECRETS.md) | what is a secret, where it is injected, how it is rotated |
| [`docs/WEB.md`](./docs/WEB.md) | the local-first site: storage, providers, hosting, limits |
| [`docs/DEPLOY.md`](./docs/DEPLOY.md) | automated deployment: token, secrets, workflow, rollback |
| [`docs/PROXY.md`](./docs/PROXY.md) | owner-key mode: hide Settings, keys in Worker secrets |
| [`docs/REACT.md`](./docs/REACT.md) | the React page: build, state, and how it was migrated |
| [`docs/DECISIONS.md`](./docs/DECISIONS.md) | why it is built this way, and what would reverse it |
| [`docs/RELEASE.md`](./docs/RELEASE.md) | how a release is cut, and what each one contained |

`npm test` builds the page, type-checks and runs the suite; `npm run typecheck`
runs only the compiler, `npm run test:ui` runs the page's tests, and
`npm run test:web` drives the local-first site in a real browser.

---

## License

MIT — see [LICENSE](./LICENSE).
