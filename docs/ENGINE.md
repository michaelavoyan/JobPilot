# Engine architecture

Diagrams only. For the reasoning see [`DECISIONS.md`](./DECISIONS.md); for the
package rules see [`../AGENTS.md`](../AGENTS.md); for learning see
[`LEARNING.md`](./LEARNING.md).

---

## 1. A run

```
   profile.yaml · market.yaml
            │
            ▼
   plan.ts ──▶ model ──▶ run-plan.json      field · tracks · exclusions · queries
            │                              reused while its input key matches
            ▼
   storage/backup.ts ──▶ config/backups/jobs-<stamp>.db   (one, when decisions change or weekly)
                                     │
                                     ▼
   discoverBeforeRun ──▶ boards     every run · the plan's queries
                                     │
                                     ▼
   ingest/            adapters, one per platform, plus the global feeds
                                     │
                                     ▼
   enrich/            clean html · language · salary · city
                                     │
                                     ▼
   storage/           upsert · dedupe by description hash · queue pending
                                     │
                                     ▼
   score/             every posting · batches · temperature 0 · strict JSON
                                     │
                                     ├────────▶ a 0 is stored, never listed
                                     ▼
   storage/           scores + variant + rule version · learning_runs
                                     │
                                     ▼
   deliver/           digest.md · telegram (optional)
                                     │
                                     ▼
   audit.ts           runs/<stamp>.log and runs/<stamp>.json
```

The plan comes first because everything downstream is scoped by it: which titles
are in a track, which functions are excluded, which sources and queries to use.
`pipeline.ts` owns this order. Nothing else decides it. Every collaborator is
injected through `PipelineDeps`, so the order is testable without a model.

---

## 2. Entry points

```
   cli.ts                       server/server.ts        web/worker.ts
 (npm run …)                    (optional HTTP)         (the page)
      │                               │                       │
      │ direct calls                  │ direct calls          │ hosts the
      │                               │ + SSE                 │ engine, SSE
      └───────────────┬───────────────┴───────────────────────┘
                      ▼
                  engine/
     pipeline · discovery · discover-list · ingest · enrich
     filter · score · learn · profile · deliver · report · schedule
                      │
                      ▼
                storage/db.ts · storage/backup.ts
```

The server never reimplements the pipeline, so the page and the terminal
cannot disagree.

---

## 3. Discovery

Two paths, one directory.

```
   with a search key                        without a key
   ─────────────────                        ──────────────
   Brave / Google CSE                       Wikipedia · public company
        │                                   directory (IL)
        │                                         │
        ▼                                         ▼
   ATS urls from results                   company names
        │                                         │
        │                                         ▼
        │                                   slug candidates
        │                                   (name and website)
        │                                         │
        ▼                                         ▼
   GET the board ────────┬─────────────── GET the board
                         │
                         ▼
              identity check: the board must
              name the company we asked for
                         │
                         ▼
              boards with ≥1 open role
                         │
                         ▼
                    the directory
```

- The plan supplies up to eight extra discovery queries. Every run also sweeps
  every city in the market against every ATS domain; the plan's queries are
  added, never substituted, so a narrow plan cannot hide the rest of the market.
- Queries run in a small pool (`SEARCH_CONCURRENCY`, default 4), and results are
  stored by query position: the candidate set and its order are unchanged. One
  provider failure stops new queries from starting; the ones in flight finish.
- Search finds boards by query; it is precise and needs a credential.
- The keyless path guesses slugs and verifies them. Measured yield on the three
  original platforms: about one board per fifteen names.
- `discover-list` remembers every Wikipedia name it probed, so a daily run does
  not ask the same companies again.
- For Israel, `COMPANY_LIST=1` adds a public company directory. Its ~900 names
  are read in full on every run; names already in the directory are skipped and
  the rest are probed against the six platforms that accept a company slug. No
  attempt memory: a name that produced no board is probed again.
- `collect` reads `boards` from storage. There is no company file.

---

## 4. Scoring

```
   survivors (job × track)
        │
        ▼
   batch of BATCH_SIZE ──▶ prompt ──▶ model ──▶ strict JSON
                              ▲                     │
                              │                     ▼
                    learning block          parse · retry · split on truncation
                    (only when earned)             │
                                                   ▼
                                          one score per job per track
                                          + reasons + flags
```

- **Temperature 0.** Scoring is a measurement, not a writing task.
- **`SCORE_SAMPLES`** (1–3, default 1) repeats the call and averages. The model
  disagrees with itself by up to 16 points between identical runs.
- **A failed batch is never written as 0.** It is reported and left unscored.
- **`variant` and the rule version** are stored with every score, so a learned
  score is distinguishable from a baseline one and old rules are not compared
  with new.
- **Shadow scoring** repeats a bounded subset without learning, so `eval` has a
  baseline twin to compare against. It rotates through postings so coverage
  grows.

---

## 5. Profile

```
   CV (pdf · docx · md)
        │
        ▼
   profile/extract.ts ──▶ model ──▶ normalise
        │
        ▼
   profile/write.ts ──▶ config/profile.yaml
                        (preferences carried over)
```

A scanned PDF is refused rather than turned into an empty profile.

---

## 6. Packages

```
src/ui (components) ──▶ src/web (worker) ──▶ src/engine ──▶ src/storage
src/server (optional) ──▶ src/engine ──▶ src/storage
```

Enforced by `tests/structure.test.ts`.
