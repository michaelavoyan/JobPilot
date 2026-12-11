# The run, in pseudocode

`Find jobs` on the site and `npm run run` in the CLI execute the same function.
This is the whole algorithm, in order, with no framework detail. The code is the
authority; this page is for reading.

```text
RUN(db):

  runId = startRun()

  ── 1. PLAN ──────────────────────────────────────────────
  profile = loadProfile()
  market  = loadMarket()
  key     = hash(profile, market, cities, enabledAdapters)

  if storedPlan exists AND meta.plan.key == key AND REPLAN != 1:
      plan = storedPlan                      # same inputs, same prompt: reuse it
  else:
      plan = MODEL.plan(profile, market, capabilities = all adapters)
      savePlan(plan); meta.plan.key = key

  require plan exists, else abort          # no target, no run

  ── 2. BACKUP ────────────────────────────────────────────
  if decisions or learning_constraints changed since the last backup
     OR last backup older than 7 days
     OR no snapshot exists:
       VACUUM INTO one snapshot; keep only the newest

  ── 3. GROW THE DIRECTORY (before fetching) ──────────────
  if DISCOVER_ON_RUN:
      names = Wikipedia categories
      probe unseen names; add verified boards; remember attempts

  if COMPANY_LIST and market.country == "IL":
      companies = GET israelhightech.com/directory   # anon key read from its bundle
      for each name not already in boards:
          probe Greenhouse, Ashby, Lever, SmartRecruiters, Workable, HiBob
          using slug candidates from the name and its domain
          add boards that report at least one open role

  ── 4. COLLECT ───────────────────────────────────────────
  COLLECT():

      # 4a. search-driven discovery, every run
      if a search provider is configured:
          queries = plan.discovery.queries        # at most 8, added
                    + every city × ATS domain      # the full sweep, never replaced
          urls = POOL(queries, concurrency = 4)    # result order preserved
          candidates = unique(parseAtsUrl(urls))
          for each candidate in POOL(size = 8):
              probe the board; keep it if it has open roles in the chosen bands
          store new boards

      revive boards that were disabled but still hold postings
      companies = every enabled board
      adapters  = every enabled source, plus keyless defaults
      keywords  = plan.field.label + plan.track labels

      for each adapter in PARALLEL:
          jobs += adapter.fetch(companies of that source, market, keywords)
          if the adapter is company-scoped:
              mark its postings not seen this run as inactive

      upsert jobs:
          same id  → update
          new id   → insert
      return counts and source errors

  ── 5. SCORE EVERY POSTING ───────────────────────────────
  SCORE():

      DELETE scores, rejects                 # no reuse: this run's judgement only
      jobs = every active posting

      for batches of 20 jobs, 4 batches in flight:
          prompt = rubric + contract + profile + tracks + learning + jobs
          reply  = MODEL(prompt)
          for each job × track:
              store score 0..100 + reasons + flags

      # 0 = "not for this candidate": stored, never listed
      # no title gate and no keyword filter in front of the model

  ── 6. DIGEST (optional output) ──────────────────────────
  matches = active, undecided jobs with score ≥ MIN_SCORE (default 65)
  write a markdown digest from the best 15
  push to Telegram if configured

  ── 7. LEDGER ────────────────────────────────────────────
  record board yield
  retire a board only when its feed returned nothing for 14 runs
  finishRun(summary)

  return summary
```

The list is a separate query, not part of the run:

```text
LIST(min = 1, q = "", remote = false):

  jobs = active postings
         where best track score ≥ min
         and no Applied/Skip decision
         and title or company matches q
         and (not remote OR the posting is remote)
  order by score descending
```

Two invariants:

1. The plan comes from the model, never from a field or keyword catalog.
2. Every fetched posting reaches the model; only a score of 0 hides it.
