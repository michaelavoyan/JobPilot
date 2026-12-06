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
   git tag -a v0.12.22 -m "JobPilot 0.12.22"
   git push origin v0.12.22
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

Commit `docs/releases/vX.Y.Z.md` before tagging. The workflow **fails** without
it. Generated notes list what changed and never state what was not verified, and
a release that omits its limits is incomplete.

### Continuous integration

| Job | Required | Purpose |
|---|---|---|
| `test` | yes | Node 24, the declared floor |
| `test-next` | no | Node 26, early warning |
| `audit` | no | `npm audit --omit=dev --audit-level=high` |

The workflows run with read-only token permissions; only `release` gets
`contents: write`. Both can be started by hand with `workflow_dispatch`.

### What the notes must contain

- what changed, in the user's terms
- what was actually verified (tests, platforms, live runs)
- **what was not verified** — the Telegram path, discovery without a key, a
  fresh install
- known limits, stated plainly

A release note that only lists features is incomplete.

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
