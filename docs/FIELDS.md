# Fields

A field is what the candidate searches for. It is more than a label: it decides
which titles are out of scope, which tracks are scored and how the model is
briefed.

Four fields ship:

| id | Label |
|---|---|
| `it` | Hi-Tech & Software |
| `product` | Product & Design |
| `sales` | Sales & Customer Success |
| `finance` | Finance & Accounting |

`DEFAULT_FIELD` is `it`, so a profile without a field keeps the old behaviour.

## What a field contains

`src/engine/fields.ts` holds one entry per field:

- `excludeTitles` — roles from another field. Matching is a case-insensitive
  substring, so entries are phrases (`account executive`, `software engineer`),
  never bare words like `manager` or `sales`. A corpus test asserts that no
  field excludes its own tracks in either direction.
- `context` — one line for the scorer, e.g. "product management, product design
  and user research — not the engineers who build it".

## Fields and tracks

Tracks carry a `field` attribute (`src/engine/config.ts`). `loadTracks()` rejects
an unknown field, and a declared field with no enabled track fails the run
instead of scoring nothing silently.

`fieldsForProfile(profile)` returns the primary field plus up to two adjacent
ones; `enabledTracksForFields(tracks, fields)` selects their tracks. The run,
digest, site state, learning and discovery all use that selection.
`profileHash()` includes `field` and `also_fields`, so changing either re-scores
rather than reusing another field's scores.

The tracks for a profile's field are derived from its CV: after extraction, one
model call proposes 2–4 tracks with titles, level, brief and weights, which are
validated and written to `tracks.yaml` with `generated: true`. The shipped tracks
below are the fallback for a profile without a CV and remain for the fields the
CV did not target. A generated file is never merged with the shipped catalog.

Each field ships three tracks:

| Field | Tracks |
|---|---|
| `it` | senior EM / group lead, director / head of engineering, AI enablement |
| `product` | group/lead product manager, product designer, UX researcher |
| `sales` | account executive, SDR/BDR, customer success |
| `finance` | FP&A analyst, accounting/controller, finance leadership |

Write track keywords in every language the market publishes in. Hebrew titles
are in the corpus because English-only keywords silently drop them.

## The page

The **What** selector lists only fields that have enabled tracks
(`fieldsWithTracks`), so it cannot offer a field the run would reject. It is
locked while there is one option.

**Also open to these fields** adds up to two adjacents. The write path validates
known ids, no duplicates, the primary not also adjacent, and the cap
(`invalidFieldSelection`). A new CV upload keeps the selection with locations,
salary floor, interests and authorisation.

## Filtering

`hardFilter` applies, in order:

1. track title exclusions, then track includes (explicit interests widen it);
2. field exclusions;
3. market seniority traps;
4. clearance requirements;
5. location and remote scope;
6. the salary floor — skipped, with a `commission_heavy` flag, when the posting
   quotes OTE or commission, because that number is a total, not a base.

## Discovery

A board is accepted only when it has at least one role in the chosen fields,
counted by title rather than by headcount. `countRoles()` handles Lever,
Greenhouse, Ashby and Comeet payloads; `matchedRoles` is reported next to
`openRoles` and reaches the page's run summary. Without a readable profile every
role counts, which keeps directory seeding unchanged.

Queries are still `ATS host + city`; a field keyword was considered and is not
used. The site exposes no company controls: a small or stale directory is topped
up automatically before a run (`discoverIfDue`) when a search key exists — at
most weekly, covering every municipal city in the market (78 × six ATS, plus the country, 474
queries for Israel), whatever the directory size. Without a key the site reads
RemoteOK only.

## Scoring and pay

- `buildSystem(country, field)` names the field; the rubric talks about a
  toolset, not a stack.
- Extraction records tools, systems and platforms under `stack` — CRM, ERP,
  spreadsheets, BI — not technology names only.
- Commission-heavy postings carry `commission_heavy` and skip the floor; a plain
  salary below the floor is still rejected.

## Learning and measurement

`buildLearning(db, profile, tracks)` reads only the chosen fields: calibration,
examples and preferences cannot leak from Hi-Tech into Finance. Without a
profile the whole history is used (CLI-only case).

`npm run eval -- --field <id>` ranks one field and scopes labels to postings
scored there; the 30-label gate cannot pass on another field's decisions.

**The per-field numbers do not exist yet.** The harness is in place; it needs 30
labelled postings per field (applied or skipped) before a threshold means
anything. Until then this repository does not claim that the new fields rank as
well as Hi-Tech.

## Adding a field

1. Add an entry to `FIELDS` with phrase exclusions and a context line.
2. Add three tracks to `templates/tracks.yaml`, each with `field: <id>`.
3. Add a corpus of 40 titles to `tests/fields.test.ts`, including 10 in Hebrew.
4. Run `npm test`: the corpus, the field-vs-track invariant and the selection
   tests must pass.
5. Label 30 postings in the field before quoting a score threshold.

Existing installs gain the field automatically: on boot the web backend appends
tracks that are missing from the stored `tracks.yaml` and leaves the rest
untouched (`mergeTracksConfig`). A template `version` bump also appends shipped
title keywords that the stored track lacks — this is how the Hebrew terms reach
an install created before they existed. Nothing the user added is removed; a
keyword they deleted returns on a version bump. A local CLI install copies the
template or reruns `init`.

## Limits

- Israel only: one `market.yaml`, ILS monthly pay, no other language keywords.
- One primary field plus two adjacents; a third is a different search.
- No per-field ranking evidence yet.
