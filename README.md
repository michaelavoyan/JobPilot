# JobPilot

> **An AI-driven job search that learns you.**
> Upload a CV. The model decides what to search for, scores every posting it
> finds, and recalibrates itself from the jobs you apply to and skip.

[Live site](https://jobpilot.michael-avoyan.workers.dev) ·
[How it works](#-how-it-works) ·
[Run it](#-run-it) ·
[Docs](#-for-contributors)

![JobPilot](docs/screenshot.png)

---

## ✨ Why

Job hunting is a search problem with too much noise: hundreds of postings, most
of them the wrong level, the wrong place or the wrong field.

JobPilot reads your CV, works out what you should be looking for, and reads the
career pages of the companies that hire for it. You get a short list, scored
and explained. No keyword lists to maintain, no filters to tune.

## 🧠 How it works

| | Step | What happens |
|---|---|---|
| 1 | **Plan** | The model reads the CV and decides the field, the tracks, the roles to exclude and the queries. The plan is reused until the CV or the market changes. |
| 2 | **Discover** | With a search key, a web search finds company careers pages on eight ATS platforms. Without one, the global RemoteOK feed and, for Israel, a public company directory supply the names. The directory grows by itself. |
| 3 | **Fetch** | Every company in the directory is read, whatever its current titles. Nothing is dropped by a title rule. |
| 4 | **Score** | **Every** posting goes to the model, 0–100 against your profile, with the reasons in plain words. A score of 0 means "not for this candidate": it is stored, never shown. Everything above 0 is listed, best first. Search by title or company — matches are marked on the card — and set a minimum fit when you want one; the view stays in the address bar. |
| 5 | **Learn** | Your **Applied** and **Skip** decisions become calibration: the next run is scored against your own choices. |

The plan is the model's, not a config file: no field catalog and no keyword
list. The scoring rubric is prose in the prompt, and the model decides every
number; no rule in the code filters postings in front of it.

This makes a run cost model calls in proportion to the directory, not to a
shortlist. Expect minutes and a real token bill, not seconds.

## 🔎 Where the jobs come from

Company career pages, read from their public APIs — never scraped:

| | Platform | Covers |
|---|---|---|
| 🟢 | **Greenhouse** | companies' own job boards |
| 🔵 | **Lever** | companies' own job boards |
| 🟣 | **Ashby** | companies' own job boards |
| 🟠 | **Comeet** | Israeli companies' careers sites |
| 🟡 | **Workable** | a country-wide feed |
| ⚪ | **HiBob** | companies that run careers on HiBob |
| 🟤 | **Workday** | enterprise career sites |
| 🔴 | **SmartRecruiters** | companies that run careers on SmartRecruiters |
| 🟠 | **Adzuna** | a country-wide feed in 16 markets |
| 🔎 | **Jooble** | a licensed aggregated feed |
| 🌍 | **RemoteOK** | a global remote-jobs feed |

Discovery searches those eight ATS domains. LinkedIn and Indeed are out of
scope by design: neither offers a public search API, and scraping breaches
their terms. Aggregated reach comes from licensed feeds (Adzuna, Jooble), not
a scraper.

An Israeli run also reads a public company directory,
[israelhightech.com/directory](https://www.israelhightech.com/directory/), and
probes every name it does not already have against the platforms that accept a
company slug.

## 🔁 It learns you

Mark jobs **Applied** or **Skipped** and the next run is scored against what you
actually chose: those postings travel with the prompt, with the scores they
received. Nothing is fine-tuned — the judgement is recalibrated on every run.

It starts at **5 applied and 10 skipped**. Below that a handful of clicks is
noise, so the scorer runs on your profile alone.

If you write a note when you skip something — "too far", "no more adtech" — the
page proposes a rule. Nothing changes until you confirm it.

<img src="docs/learning.png" width="640" alt="The learning panel: decisions, where the bar sits, and proposed rules" />

## 🚀 Run it

The product is a static site that keeps everything in your browser: SQLite in
OPFS, settings in IndexedDB. No account, no JobPilot server.

```bash
git clone https://github.com/michaelavoyan/JobPilot.git
cd JobPilot
npm install
npm run dev:web      # http://127.0.0.1:5174
```

Then, on the page:

1. Add your model key in **Settings** (owner-mode deployments supply it).
2. Drop your CV — PDF, Word or Markdown.
3. Choose your country.
4. Press **Find jobs**.

A search key is optional: with one, the directory is discovered from the eight
ATS platforms; without one, the global RemoteOK feed and, for Israel, the public
company directory are used.

To build: `npm run build:web`, then serve `dist/web` from a host that sets
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`. Details in
[`docs/WEB.md`](docs/WEB.md).

The Node CLI, scheduler and local server are optional, for power users and the
engine's tests: [`docs/SERVER.md`](docs/SERVER.md).

## 🔒 Private by default

Your CV, jobs and decisions stay in the browser that opened the site. Two things
leave, because you asked for them: CV and job text sent to the model provider,
and discovery queries sent to the search provider. In owner mode a Cloudflare
Worker proxies those calls so the key stays in a secret.

**Settings** in the header holds the keys, the data and the tour: export a copy,
import one, open the privacy notice, or clear everything in this browser and
start over.

## 👋 After you decide

| | |
|---|---|
| **Apply** | Opens the job. Nothing is saved. |
| **✓ Applied** | Saves it and clears it from the list. |
| **✕ Skip** | Hides it from every future list. |

Changed your mind? **Undo**, or restore from **hidden**. Your choice stays
counted in the record either way.

## 🛠 For contributors

Seven packages — `ui`, `web`, `worker`, `shared`, `server`, `engine`, `storage` —
with the rules in [`AGENTS.md`](AGENTS.md), enforced by `npm test`.

| Read | For |
|---|---|
| [`docs/ENGINE.md`](docs/ENGINE.md) | a run, discovery, the profile path |
| [`docs/ALGORITHM.md`](docs/ALGORITHM.md) | the run, end to end, in pseudocode |
| [`docs/FIELDS.md`](docs/FIELDS.md) | the run plan: target, tracks, limits |
| [`docs/LEARNING.md`](docs/LEARNING.md) | decisions → calibration → measurement |
| [`docs/WEB.md`](docs/WEB.md) | the local-first site |
| [`docs/PROXY.md`](docs/PROXY.md) | owner mode and the diagnostics flag |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | why it is built this way |
| [`docs/RELEASE.md`](docs/RELEASE.md) | how a release is cut |

Everything else lives in [`docs/`](docs): storage, server, deployment, secrets,
the React page and the trunk-based workflow.

```bash
npm test          # type-check, then the Node suite
npm run test:ui   # the component tests
npm run test:web  # the site in a real browser
```

> **Status: early prototype.** Built for one person and a hi-tech job search in
> Israel. The design anticipates more markets and fields; the interface and
> scoring will change. Issues and pull requests are welcome.

## 📄 License

MIT — see [LICENSE](LICENSE).
