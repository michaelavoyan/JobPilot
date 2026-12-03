# Fields: Product & Design, Sales & CS, Finance & Accounting / FP&A

Status: **shipped**, including adjacent fields: a profile searches one primary
field plus up to two others. The one open item is the per-field measurement,
which needs 30 labelled postings per field; the plan for it is below. It describes what end-to-end support for
three more fields costs, in the order the changes must land.

Assumption, stated so it can be rejected: the market stays Israel (one
`market.yaml`), a profile has one field, and every field uses the existing
directory of Greenhouse, Lever, Ashby and Comeet boards.

---

## 1. Why this is not three entries

`src/engine/fields.ts` says a field is one entry: `id`, `label`,
`excludeTitles`, `context`. That is true for what the *filter* needs. It is not
enough to make a field work:

| Mechanism | Today | Consequence for a fourth field |
|---|---|---|
| Track selection | `loadTracks()` returns every enabled track; the pipeline scores each posting against all of them | Three fields × three tracks would score every posting nine times, across fields that exclude each other |
| Field gate | `hardFilter` step 3 drops titles matching `field.excludeTitles` | A field whose exclusion list contains another field's core role deletes its own results |
| Discovery | Probes a board and counts **all** open roles | A company with 400 sales roles and no design roles is accepted as a design source |
| Scoring prompt | "You are a strict technical recruiter…" | Wrong posture and vocabulary for finance and sales |
| Extraction | Rule 6: `stack` = technology names only | A sales or finance CV yields an empty stack; harmless but lossy |
| Calibration | Learning is per **track** (`learn.ts`) | New tracks start at zero examples; the "Use it" suggestion is meaningless until labelled |
| UI | Field select is disabled while there is one option, comment says "one choice today" | It enables itself once entries exist — correct, but the comment and tests assert the old state |

So the work is: tags on tracks, per-field track selection, discovery that reads
titles, copy and prompts that are not tech-specific, a title corpus per field,
and labelled postings before any threshold advice is shown.

---

## 2. The flow today, end to end

| Step | File | Behaviour |
|---|---|---|
| Field list | `src/engine/fields.ts` | `FIELDS`, `DEFAULT_FIELD = "it"` |
| API surface | `src/web/api.ts`, `src/server/server.ts` | State returns `fields: FIELDS`; field save validates against `FIELDS` |
| UI | `src/ui/components/wizard/FieldStep.tsx` | Select, disabled while `options.length <= 1` |
| Filter | `src/engine/filter/rules.ts` | Step 3 rejects on `field.excludeTitles` after the track title include matches |
| Prompt | `src/engine/score/prompt.ts` | `buildProfileBlock` adds one line; `buildSystem` says "technical recruiter" |
| Tracks | `src/engine/config.ts` → `loadTracks()` | Global list; no field attribute |
| Pipeline | `src/engine/pipeline.ts` | `tracks.filter(enabled)`, scores all of them for every posting |
| Hash | `config.ts` → `profileHash()` | Includes track key/brief/weight, **not** `profile.field` |
| Discovery | `src/engine/discovery.ts` | `buildQueries(market, cities)` = ATS host + place; verification counts all roles |
| Extraction | `src/engine/profile/extract.ts` | `stack` means technologies |

---

## 3. Design

### 3.1 The three field entries

Proposed verbatim. Exclusions are phrases, never bare function words: matching
is a case-insensitive substring, so `manager`, `analyst`, `engineer`,
`designer`, `account` and `sales` would each delete far more than intended.

```ts
{
  id: "product",
  label: "Product & Design",
  excludeTitles: [
    "software engineer", "backend engineer", "frontend engineer", "full stack",
    "devops", "site reliability", "data engineer", "data scientist",
    "qa engineer", "engineering manager", "solutions engineer",
    "account executive", "sales development", "recruiter", "talent acquisition",
    "marketing manager", "accountant", "financial analyst", "customer support",
  ],
  context:
    "product management, product design and user research — the people who " +
    "decide what to build and how it feels, not the engineers who build it",
},
{
  id: "sales",
  label: "Sales & Customer Success",
  excludeTitles: [
    "software engineer", "backend", "frontend", "devops", "data scientist",
    "qa engineer", "product manager", "product designer", "ux researcher",
    "accountant", "financial analyst", "controller", "recruiter",
    "marketing manager", "engineering manager",
  ],
  context:
    "quota-carrying and customer-facing revenue roles — account executives, " +
    "SDRs, customer success — not engineering, product or finance",
},
{
  id: "finance",
  label: "Finance & Accounting",
  excludeTitles: [
    "software engineer", "backend", "frontend", "devops", "data scientist",
    "qa engineer", "product manager", "product designer", "ux researcher",
    "account executive", "sales representative", "sales development",
    "customer success", "recruiter", "marketing manager", "engineering manager",
  ],
  context:
    "accounting, financial planning and analysis, and finance leadership — " +
    "the people who close the books, build the plan and own the numbers",
},
```

Two deliberate choices:

- **`finance` does not exclude `sales`.** "Sales Finance Analyst" is finance.
  It excludes the specific sales titles instead.
- **`solutions engineer` is out of all three.** It is a pre-sales engineering
  role; today it belongs to `it`, and no field may silently claim it.

Sample exclusions are illustrative, not exhaustive; each list ships with the
title corpus in §5.1 that proves it.

### 3.2 Tracks per field

Three tracks each, because one blended ranking collapses genuinely different
searches — the same reason `tracks.yaml` has three tech tracks today.

| Field | Key | Label | Weight | Must include | Must exclude |
|---|---|---|---|---|---|
| product | `p_group_pm` | Group / Lead Product Manager | 1.0 | product manager, group product manager, product lead, head of product, product director | project manager, program manager, product marketing, product owner |
| product | `p_design` | Product Designer | 1.0 | product designer, ux designer, ui designer, interaction designer, design lead, design systems | graphic designer, web designer, brand designer, motion designer |
| product | `p_research` | UX Researcher | 0.7 | ux researcher, user researcher, design researcher, research lead | market research, clinical research |
| sales | `s_ae` | Account Executive | 1.0 | account executive, account manager, sales executive, enterprise sales, mid-market sales, sales lead | accountant, accounting, customer success, sales development |
| sales | `s_sdr` | SDR / BDR | 0.8 | sales development, business development representative, sdr, bdr, lead generation | business development manager, partnerships, account executive |
| sales | `s_csm` | Customer Success | 1.0 | customer success, client success, csm, onboarding manager, renewals, technical account manager | customer support, technical support, call center |
| finance | `f_fpa` | FP&A / Financial Analyst | 1.0 | fp&a, financial analyst, finance analyst, planning and analysis, finance business partner | financial advisor, investment analyst, credit analyst |
| finance | `f_accounting` | Accounting / Controller | 1.0 | accountant, controller, bookkeeper, accounting manager, chief accountant | document controller |
| finance | `f_leadership` | Finance Leadership | 0.8 | finance manager, head of finance, cfo, vp finance, finance director, treasurer | financial planning |

YAML shape, after the schema change in §3.3:

```yaml
tracks:
  p_group_pm:
    field: product
    label: "Group / Lead Product Manager"
    enabled: true
    weight: 1.0
    order: 1
    brief: >
      A product manager owning a product area at a company with real users,
      with evidence of discovery and delivery. Not a project manager and not a
      people-management role.
    title_include: [product manager, group product manager, product lead]
    title_exclude: [project manager, program manager, product marketing]
```

The `brief` is the only place the scorer learns what the track values; the
existing tech briefs are a template, not a wording to copy.

### 3.3 Track schema and selection

```ts
export interface Track {
  // existing fields…
  /** The field this track belongs to. Absent means "it", for old configs. */
  field?: string;
}
```

Changes:

1. `loadTracks()` defaults `field` to `"it"` and **throws** when it names an
   unknown field. A typo must fail loudly, not score silently.
2. `tracksForField(tracks, profile.field)` filters; if a valid field has no
   enabled track, the run fails with a configuration error naming the field.
3. Selection replaces `loadTracks().filter((t) => t.enabled)` in the four
   call sites: `pipeline.ts` (×2), `web/api.ts`, `server/server.ts`; the CLI
   paths go through the pipeline.
4. `profileHash()` adds `field` to its payload. Today swapping field between two
   fields with identical track sets would reuse stale scores.
5. The field save path validates the selection: known ids, no duplicate, the
   primary is not also adjacent, and at most two adjacents.
6. `fieldsForProfile(profile)` returns the primary and adjacents;
   `enabledTracksForFields(tracks, fields)` selects their tracks, and the run,
   digest, state, learning and discovery use it. `profileHash()` includes
   `also_fields`, so adding an adjacent re-scores instead of reusing.

All existing tracks get `field: it` in the same PR. That PR is invisible to
users: same tracks, same scores, one re-score of stored rows because the hash
payload changes. Sequence it before any new field entry.

**Shipping a field to existing installs.** The browser seeds `/config` from
`templates/` only when a file is missing, so an existing install would keep its
first `tracks.yaml` and never offer a new field. Two mechanisms close that:

- `mergeTracksConfig()` in `engine/setup.ts` appends tracks that exist in the
  template but not in the stored file. Existing keys, briefs and formatting are
  untouched; an up-to-date file returns `null` and is not rewritten.
- The web backend calls it after `initConfig()` on boot, so the next page load
  gains the field without losing edits.

The CV path preserves the choice: `renderProfileYaml` writes no field, so the
upload handler copies the previous `field` next to `locations`, `comp_floor`,
`interests` and `authorization_must_pass`. Without that, re-uploading a CV would
reset the whole search to Hi-Tech.

The field list is also derived from what exists: `fieldsWithTracks()` returns
only fields with at least one enabled track, so a directory never offers a
field that would fail at run time. A local CLI install owns its
`config/tracks.yaml`; copy the new tracks from `templates/tracks.yaml` or rerun
`init` into a fresh directory to gain the field.

### 3.4 Discovery that knows the field

Two separate problems:

**Acceptance.** Verification counted all roles on a board (`countJobs`). Make it count roles whose titles match the field's tracks:

```
countMatchingJobs(ats, payload) → titles filtered by
  track.title_include (any field track)
  and not track.title_exclude
  and not field.excludeTitles
```

- Extract the title test from `hardFilter` into a pure
  `isTitleInField(title, field, tracks)` and call it from both, so discovery and
  the run cannot drift.
- Bands apply to the **matched** count, not the total.
- Report both numbers (`openRoles`, `matchedRoles`) in the discovery summary;
  persist nothing new, so no migration. A directory without a readable profile
  falls back to counting every role, so the seeding path is unchanged.
- Keep the old behaviour for boards already stored: a field change must not
  delete the directory.

**Queries.** `buildQueries` is `ats host + place`, which is field-blind. Add an
optional field keyword (`product`, `sales`, `finance`) and measure yield before
making it the default: Serper's free tier rejects `site:` plus a quoted phrase,
and a third term may reduce the result set.

### 3.5 The title traps

The substring matcher is the main source of silent loss. These cases get tests:

| Title | product | sales | finance | it |
|---|---|---|---|---|
| Sales Engineer | out | out (track excludes) | out | out today |
| Project Manager | out | out | out | out |
| Program Manager | out | out | out | out |
| Product Marketing Manager | out | out | out | out |
| Customer Success Manager | out | **in** (`s_csm`) | out | out today |
| Account Executive | out | **in** (`s_ae`) | out | out today |
| Sales Finance Analyst | out | out | **in** (`f_fpa`) | out today |
| Financial Controller | out | out | **in** (`f_accounting`) | out today |
| Document Controller | out | out | out (`document controller`) | out |
| Graphic Designer | out | out | out | out today |
| Product Designer | **in** (`p_design`) | out | out | out |
| Engineering Manager | out | out | out | **in** today |

### 3.6 Scoring and prompts

- `buildSystem`: "strict technical recruiter" becomes "strict recruiter for the
  candidate's field", and the field label goes into the system block next to
  the country.
- Rubric rules 2–3 (management titles, reports) stay: they are true in every
  field.
- `buildProfileBlock` already prints the field line; no change.
- Batch shape stays one call per posting with its eligible tracks. With
  per-field selection that is three tracks, the same as today.

### 3.7 Pay: OTE, commission and annual quotes

`enrich/comp.ts` parses currency, amount and period; `comp_floor` filters.
Sales postings quote OTE and split base/commission; finance quotes annual USD
in a monthly ILS market.

- Add a flag `commission_heavy` when the text contains OTE/commission and the
  parse picked the total; never drop a posting on `comp_floor` from that flag.
- Annual quotes are already converted by `toMonthly`; keep, and add fixtures
  for "$120k/year" and "OTE 400k ₪".
- Do not attempt to model commission splits. The scorer sees the text.

### 3.8 UI and API

- `FieldStep`: remove the "one choice today" comment and the disabled state
  stays correct (`options.length <= 1`). Add one line under the select naming
  what the field controls: exclusions and the scoring prompt.
- State shape needs no change; `fields` is already the list.
- Server and web validation already accept any `FIELDS` id.
- Wizard tests currently assert the first option is "Hi-Tech & Software" and
  the value `it`; they keep passing and gain an "options length" case.

### 3.9 Extraction

`stack = canonical technology names only` becomes "tools, systems and platforms
the CV names — languages, frameworks, CRM, ERP, spreadsheets, BI". The field
key stays `stack` to avoid a schema change; only the prompt and the docs
change. Scoring already treats tool overlap as weaker than domain and scope.

### 3.10 Learning and calibration

- Learning is keyed by track (`learn.ts`), so new tracks start clean. Good.
- A field's minimum-score suggestion appears only when **that track** has
  applied and skipped samples; verify the panel does not blend fields when the
  profile switches.
- `SCORE_SAMPLES` consistency checks run per field fixture, not only tech.
- Labels: 30 decisions per field before any threshold is quoted publicly.

---

## 4. Work breakdown

Each PR is independent, green on its own, and roughly ≤400 changed lines
excluding tests. Order matters.

| # | PR | Content | Acceptance |
|---|---|---|---|
| 1 | `feat(engine): tag tracks with their field` | `Track.field`, loader default + validation, `tracksForField`, four call sites, `profileHash` includes field, all tracks tagged `it` | Suite green; a field with no tracks fails with a clear error; existing scores re-scored once; no copy change |
| 2 | `feat(fields): Product & Design` | field entry, 3 tracks, corpus, wizard note | 40-title corpus green; `p_design` accepts "Senior Product Designer"; "Project Manager" and "Graphic Designer" rejected; UI select enabled with two options |
| 3 | `feat(fields): Sales & Customer Success` | field entry, 3 tracks, corpus | "Account Executive" and "Customer Success Manager" in; "Sales Engineer" and "Sales Finance Analyst" out; tech field unchanged |
| 4 | `feat(fields): Finance & Accounting` | field entry, 3 tracks, corpus | "Financial Controller" and "FP&A Analyst" in; "Document Controller" and "Sales Finance Analyst" in `f_fpa`; tech field unchanged |
| 5 | `feat(discovery): count roles in the field` | `isTitleInField` extraction, matching count, bands on matched, report both counts, optional field keyword | A sales-heavy board with no product roles is **not** added to product; one matching role is; fixtures for Lever/Greenhouse/Ashby/Comeet; no schema change |
| 6 | `fix(score): prompts and pay are field-neutral` | system wording, field label, extraction rule 6, OTE flag and fixtures | Prompt snapshot per field; "strict technical recruiter" gone; commission postings survive `comp_floor` |
| 7 | `test(fields): measure each field` | 30 labelled postings per field, precision@10 vs field baseline, token cost per 100 postings, results in `docs/LEARNING.md` | Numbers written down, including a field that underperforms |
| 8 | `docs: fields and the new release notes` | `docs/FIELDS.md` updated from plan to as-built, README, `DECISIONS.md` row | Links clean; notes state what is not verified |

PR 1 is the only risky one: it changes the score hash and forces one re-score.
Ship it alone, when the directory is small, and confirm a run completes.

---

## 5. Verification

### 5.1 Title corpus (offline, per field)

For each field, a table of 40 titles with the expected verdict per track:
`in`, `out:title_not_in_track`, `out:field_exclude`, `out:title_exclude`.
Run through `hardFilter` with a fixture profile and market. Offline, no model.

This is the test that would have caught the `sales`-inside-`Sales Engineer`
trap, and it is cheap enough to extend with every reported misfire.

Each field's corpus now includes ten Hebrew titles, and the tracks carry Hebrew
keywords. The market's Hebrew seniority patterns also lost their `\b`: Hebrew
letters are not word characters in JavaScript, so `\bמתמחה\b` never matched.

### 5.2 Real postings (live, manual)

Per field, take 10 current postings from the directory and confirm:

- no in-field title is dropped by an exclusion;
- the chosen track is the right one;
- reject reasons in the run summary are explainable.

### 5.3 Ranking quality

Per field, label 20 postings (10 applied, 10 skipped) from real data, then run
`npm run eval -- --field <id>`. The eval now scopes labels to postings that
carry a score in that field's tracks, so the 30-label gate cannot pass on
another field's decisions. Without labels it reports the field's count and
stops short of a threshold; nothing here invents them.

- precision@10 of the learned ranking against the field's baseline;
- the same for the tech field, to detect collateral change;
- record the result even when it is not better — the existing tech measurement
  already shows learned ranking below baseline in-sample.

### 5.4 Cost

Tokens and cost for 100 postings in one field, with three tracks, against the
tech field's number. Expect parity; a regression means track selection leaked.

---

## 6. Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| A field exclusion deletes its own roles | Medium | corpus per field; invariant test: no `excludeTitles` entry matches any of that field's track includes on the fixture titles |
| Cross-field words (`sales`, `account`, `controller`) over-match | High | phrases only, plus explicit corpus cases |
| Directory starves for a field | Medium | matched-role acceptance with a floor of 1; report "board with no matching roles" instead of adding it; seed 20 companies per field before judging |
| Cost triples | Low with selection, high without | PR 1 lands first; assert 3 tracks per posting in a test |
| Re-score storm on PR 1 | Certain, bounded | one hash change, one re-score, verify on a copy of `jobs.db` |
| Threshold shown on thin data | Medium | 30 labels per field before quoting a suggestion |
| Tech field regresses | Low | the tech corpus and labels stay in the suite as the control |

---

## 7. Rollout and rollback

- No environment flag: each PR leaves the product complete for the fields that
  exist. A field appears in the select only when its tracks do.
- Rollback of a field is deleting its entry and tracks; stored postings stay,
  and the next run filters with the remaining field.
- PR 1 is revertible with a single revert; scores are recomputed on the next
  run because the hash changes back.

---

## 8. Open questions

1. **Market.** Israel only, per the single `market.yaml`? A second country is a
   separate plan (currency markers, city aliases, clearance patterns).
2. **Multi-field profiles — resolved.** A profile has one primary field plus up
   to two adjacents; their tracks are scored together, and learning reads only
   those fields. The selector offers a checkbox per other field. A third
   adjacent is refused: it is a different search, not an adjacency.
3. **Hebrew titles.** Track keywords are English today, which silently drops
   Hebrew-named postings. The corpus should include 10 Hebrew titles per field.
4. **Who labels.** 90 decisions across three fields. Without them, the learning
   panel shows nothing useful for the new fields; the plan treats that as
   acceptable but says so.
5. **`it` label.** "Hi-Tech & Software" stays as the field id `it`; renaming the
   label would invalidate nothing but changes the UI string and tests.

---

## 9. Definition of done

- Three fields selectable; each has three enabled tracks and a green corpus.
- A run in any field scores only that field's tracks, with reject reasons that
  name the rule.
- Discovery refuses boards with no roles in the selected field, and the report
  says so.
- Prompts and extraction do not assume software.
- 30 labelled postings per field, precision and cost recorded, including
  failures.
- README, `docs/FIELDS.md`, `DECISIONS.md` and release notes describe the
  behaviour and its limits.
