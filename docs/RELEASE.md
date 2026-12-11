# Releases

How a release is cut, and what each one contained. The process is short because
the repository is protected: nothing reaches `main` except through a pull
request.

---

## Cutting a release

1. **Bump the version** in `package.json` and `package-lock.json` (both the
   root `version` and `packages[""]`), add `docs/releases/vX.Y.Z.md`, and open a
   PR. No feature code in that PR.
2. **Merge it.** `main` requires a green `test` check; the admin can bypass, but
   the release PR should be green.
3. **Tag from `main`:**

   ```bash
   git tag -a v0.12.73 -m "JobPilot 0.12.73"
   git push origin v0.12.73
   ```

4. **The `release` workflow does the rest.** Pushing a `v*` tag runs it, and it
   refuses to publish unless all four hold:

   - `npm test` passes
   - the tag equals `package.json`'s version
   - the tagged commit is an ancestor of `main`
   - no release with that tag exists yet

   Then it creates the GitHub release. The same tag also triggers the `deploy`
   workflow, which runs the suite, builds `dist/web` and ships it.

5. **Verify:** the run is green, the release page renders, and the notes name
   what was and was not verified.

### If publication fails

A `v*` tag cannot be moved or deleted (tag protection), so the fix is a
**retry**, not a new tag:

1. Fix the cause on `main` — usually a missing or empty
   `docs/releases/<tag>.md` — and merge it.
2. Run the `release` workflow manually with the tag as the input:
   **Actions → release → Run workflow**.

The workflow checks out the tag for the code and reads the notes from `main`, so
the notes can be corrected without touching the tag.

### Release notes are required

Commit `docs/releases/vX.Y.Z.md` before tagging; the workflow **fails** without
it. One file per tag, named exactly like the tag. Generated notes are not a
fallback.

A note must contain:

- what changed, in the user's terms
- what was actually verified — tests, platforms, live runs
- **what was not verified** — the paths nobody exercised
- known limits, stated plainly

A note that only lists features is incomplete.

### Continuous integration

| Job | Required | Purpose |
|---|---|---|
| `test` | yes | Node 24, the declared floor |
| `test-next` | no | Node 26, early warning |
| `audit` | no | `npm audit --omit=dev --audit-level=high` |

The workflows run with read-only token permissions; only `release` gets
`contents: write`. Both can be started by hand with `workflow_dispatch`.

### Secrets

Neither CI nor the release workflow needs a repository secret. Tests are
offline, and publishing uses the built-in `GITHUB_TOKEN` with `contents: write`.

If a live integration workflow is added later, its keys belong in **repository
secrets** and it must run on `workflow_dispatch` or `main` only — never on
`pull_request`, where a fork could read them. The full policy is in
[`SECRETS.md`](./SECRETS.md).

### Rules

- **Never move a published tag.** Fix forward with a new patch.
- **Semver by capability:** a new thing the agent can do is a minor release;
  fixes are a patch.
- **The version in `package.json` must match the tag.** A tarball that claims
  to be a different version is a bug.

---

## History

| Tag | Date | What it was |
|---|---|---|
| `v0.1.0` | 2026-11-21 | first complete release: CV → filter → score → digest, 32 boards, CI, screenshot |
| `v0.1.1` | 2026-11-21 | cross-site refusal, per-batch learned provenance, eval sample gate, stage semantics, silent-failure fixes |
| `v0.2.0` | 2026-11-24 | keyless discovery, in-run discovery, sample averaging, decision log, shadow rotation, scheduler and digest fixes |
| `v0.3.0` | 2026-11-25 | daily agent planner with a reason per action, stage outcomes, board yield ledger and retirement, holdout evaluation |
| `v0.4.0` | 2026-11-26 | search discovery in the daily plan (Serper), prune and revive boards, bounded queries, learned-count fixes |
| `v0.5.0` | 2026-11-30 | the page becomes React, built by Vite; one card per posting; legacy page and flag removed |
| `v0.5.1` | 2026-11-30 | discovery reports zero results and outages honestly, and counts directory growth |
| `v0.5.2` | 2026-11-30 | a stopped discovery names the failure instead of blaming the key |
| `v0.6.0` | 2026-12-02 | the local-first site: engine in a worker, SQLite in OPFS, `.env` import, tag-driven deploy |
| `v0.6.1` | 2026-12-02 | `.env` picker fix, tab icon |
| `v0.7.0` | 2026-12-02 | one-time welcome wizard; footer with copyright and profile icons |
| `v0.7.1` | 2026-12-02 | replay the wizard from the footer |
| `v0.7.2` | 2026-12-02 | Settings autosave on blur/change; Save button removed |
| `v0.8.0` | 2026-12-02 | owner-key Worker proxy; mandatory `IS_SETTINGS_ON` |
| `v0.8.1` | 2026-12-02 | version in the footer; Show welcome moved to the header |
| `v0.8.2` | 2026-12-02 | privacy notice; Medium icon; wizard leads with the AI engine, no Skip on the last step; prototype notice |
| `v0.8.3` | 2026-12-03 | Privacy notice title; the wizard's setup step follows the key mode |
| `v0.9.0` | 2026-12-03 | Four job fields, not one. |
| `v0.9.1` | 2026-12-03 | Adjacent fields, and four correctness fixes from the field work. |
| `v0.9.2` | 2026-12-03 | Owner-mode model calls work again. |
| `v0.10.0` | 2026-12-03 | The page loses company management. |
| `v0.11.0` | 2026-12-03 | Coverage without a control. |
| `v0.11.1` | 2026-12-03 | Automatic discovery now starts for an existing directory. |
| `v0.11.2` | 2026-12-03 | New track keywords reach installs that already existed. |
| `v0.11.3` | 2026-12-03 | Every market city, and keyword changes that actually apply. |
| `v0.11.4` | 2026-12-03 | The new discovery rule applies on the next run, not in a week. |
| `v0.11.5` | 2026-12-03 | Every municipal city, not just the first few. |
| `v0.11.6` | 2026-12-04 | Productive boards stop being retired for being quiet. |
| `v0.11.7` | 2026-12-04 | Scores are recomputed on every run. |
| `v0.11.8` | 2026-12-04 | Foreign remote roles are rejected, and revived boards are used immediately. |
| `v0.11.9` | 2026-12-04 | The board repair runs every time, and matches names case-insensitively. |
| `v0.11.10` | 2026-12-04 | The page says why postings were dropped. |
| `v0.11.11` | 2026-12-04 | Wider management-title recall, and the keyword upgrade runs once more. |
| `v0.11.12` | 2026-12-04 | Discovery asks for the country, not only its cities. |
| `v0.11.13` | 2026-12-04 | Two more sources: Workable and HiBob. |
| `v0.11.14` | 2026-12-04 | The new ATS proxy is reachable. |
| `v0.11.15` | 2026-12-04 | The rejection list shows example titles. |
| `v0.11.16` | 2026-12-04 | The dropped-title sample now shows management-shaped titles. |
| `v0.11.17` | 2026-12-04 | The dropped-title sample now excludes postings that were scored. |
| `v0.11.18` | 2026-12-04 | Missing track keywords are added on every boot, not only on a version bump. |
| `v0.11.19` | 2026-12-04 | The rejection panel shows the stored track configuration. |
| `v0.11.20` | 2026-12-04 | The dropped-title sample names the track, and the panel lists active tracks. |
| `v0.11.21` | 2026-12-04 | The panel lists the active tracks' title keywords. |
| `v0.11.22` | 2026-12-04 | A title can be tested against the current filters. |
| `v0.12.0` | 2026-12-04 | The catalog is gone; the plan runs the search. |
| `v0.12.1` | 2026-12-05 | Plan generation reports why it failed, and starts at CV upload. |
| `v0.12.2` | 2026-12-05 | The planner retries with a larger budget. |
| `v0.12.3` | 2026-12-05 | A successful plan clears the previous failure notice. |
| `v0.12.4` | 2026-12-05 | The plan must include generic leadership titles. |
| `v0.12.5` | 2026-12-05 | The planner budget was still too small. |
| `v0.12.6` | 2026-12-05 | Recall, visibility and weighting. |
| `v0.12.7` | 2026-12-05 | Adjacent domains are no longer scored as another field. |
| `v0.12.8` | 2026-12-05 | The plan's exclusions must cover the market's non-engineering functions. |
| `v0.12.9` | 2026-12-05 | A second model pass audits the field exclusions. |
| `v0.12.11` | 2026-12-05 | Filter repair and three interface fixes. |
| `v0.12.13` | 2026-12-05 | Scores stop punishing a short excerpt, and a level word no longer admits another |
| `v0.12.14` | 2026-12-05 | The CV upload explains what the model is doing. |
| `v0.12.15` | 2026-12-06 | A step down is priced, not disqualified; diagnostics move behind a flag. |
| `v0.12.16` | 2026-12-06 | Diagnostics are the owner's only, and the progress panels say what they mean. |
| `v0.12.17` | 2026-12-06 | The threshold reads as a number and a unit. |
| `v0.12.18` | 2026-12-06 | A run cannot start while the CV is being read. |
| `v0.12.19` | 2026-12-06 | The debug allowlist takes prefixes, so a rotating IPv6 host keeps access. |
| `v0.12.20` | 2026-12-06 | A posting that is quiet about the team is judged on what it says. |
| `v0.12.21` | 2026-12-06 | A run marks the previous answer as old instead of deleting it. |
| `v0.12.22` | 2026-12-06 | The candidate's decisions set the scale; the fixed bands are gone. |
| `v0.12.23` | 2026-12-06 | A new CV marks the old matches as outdated. |
| `v0.12.24` | 2026-12-06 | The welcome says what the product is. |
| `v0.12.25` | 2026-12-06 | Both long operations can be stopped, and a stop leaves a known state. |
| `v0.12.26` | 2026-12-06 | Stop ends when the engine ends, and a failure names its reason. |
| `v0.12.27` | 2026-12-06 | Stop actually stops the work, including the request in flight. |
| `v0.12.28` | 2026-12-06 | A stop is not a planner failure. |
| `v0.12.29` | 2026-12-06 | The CV drop zone is locked while a run is in progress. |
| `v0.12.30` | 2026-12-06 | The footer's GitHub link points at the project. |
| `v0.12.31` | 2026-12-06 | Diagnostics off, and a way to start over. |
| `v0.12.32` | 2026-12-06 | The destructive button looks destructive. |
| `v0.12.33` | 2026-12-06 | An upload is one model call, and the panel says "analyzing". |
| `v0.12.34` | 2026-12-06 | The upload panel describes the work it does. |
| `v0.12.35` | 2026-12-06 | The upload says "analyzing" once. |
| `v0.12.36` | 2026-12-06 | The footer groups what belongs together. |
| `v0.12.37` | 2026-12-06 | A run reports its duration, and the log breaks it down. |
| `v0.12.38` | 2026-12-06 | "No companies in the directory" no longer appears beside four matches. |
| `v0.12.39` | 2026-12-06 | A run reuses the plan when the CV and the market are unchanged. |
| `v0.12.41` | 2026-12-07 | The README screenshot shows what a visitor sees. |
| `v0.12.42` | 2026-12-08 | The README claims what the code does, and one claim is now true. |
| `v0.12.43` | 2026-12-08 | The fit floor starts empty, not at 65. |
| `v0.12.44` | 2026-12-08 | Data has one home, in the header. |
| `v0.12.46` | 2026-12-06 | One Settings surface, in the header. |
| `v0.12.48` | 2026-12-08 | A light theme, and a choice in Settings. |
| `v0.12.49` | 2026-12-08 | The light theme reads as a theme, not a washed-out dark one. |
| `v0.12.50` | 2026-12-08 | The header button is the same shape as the other controls. |
| `v0.12.52` | 2026-12-08 | The plan no longer chooses which platforms are read. |
| `v0.12.53` | 2026-12-08 | A truncated planner retries with more room, and a run without a target says so. |
| `v0.12.54` | 2026-12-08 | A quiet board is not a dead one. |
| `v0.12.55` | 2026-12-08 | A thin directory may look for companies after an hour, not a week. |
| `v0.12.56` | 2026-12-08 | The directory can be refilled in one action. |
| `v0.12.57` | 2026-12-08 | A CV extraction that runs out of room is retried with more room, and says why. |
| `v0.12.58` | 2026-12-09 | The directory states its size. |
| `v0.12.59` | 2026-12-09 | Every run searches for companies. |
| `v0.12.60` | 2026-12-09 | A plan is rebuilt when the market changes, not only the country. |
| `v0.12.61` | 2026-12-09 | Every posting is judged by the model. |
| `v0.12.62` | 2026-12-09 | Search and fit bands for the list, and less code that nothing uses. |
| `v0.12.63` | 2026-12-09 | Two more ways to narrow the list. |
| `v0.12.64` | 2026-12-10 | The search marks what it matched, and the fit floor is a field again. |
| `v0.12.65` | 2026-12-10 | The fit field sits where it belongs. |
| `v0.12.66` | 2026-12-10 | The list's controls are one row. |
| `v0.12.67` | 2026-12-10 | The list's controls stack on a phone. |
| `v0.12.68` | 2026-12-10 | Three more sources: Workday, SmartRecruiters and Jooble. |
| `v0.12.69` | 2026-12-10 | The remote-only filter shows whether it is on. |
| `v0.12.70` | 2026-12-10 | A public company directory feeds discovery on every Israeli run. |
| `v0.12.71` | 2026-12-10 | Sources, proxy and release history match the code. |
| `v0.12.72` | 2026-12-10 | Discovery queries run in a pool instead of one after another. |
| `v0.12.73` | 2026-12-11 | Backups follow decisions, not every run, and only one full copy is kept. |

Each release page carries the full notes:
<https://github.com/michaelavoyan/JobPilot/releases>

---

## Before a release

```bash
npm test             # builds the page, type-checks, runs the suite
npm run test:ui      # component tests
IS_SETTINGS_ON=true npm run test:web  # browser test; flag is required
npm run screenshot   # refresh README images from demo data
npm run health       # optional CLI: scheduler, last run, backups, directory
```

Then read the digest the product actually produced, not the one you expected.
The last release was delayed by a defect that was only visible in that output.
