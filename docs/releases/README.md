# Release notes

One file per tag, named exactly like the tag:

```
docs/releases/v0.5.0.md
```

The `release` workflow publishes it when the tag is pushed, and **fails if the
file is missing or empty**. Generated notes are not a fallback.

## What a note must contain

- what changed, in the user's terms
- what was actually verified — tests, platforms, live runs
- **what was not verified** — the paths nobody exercised
- known limits, stated plainly

A note that only lists features is incomplete.
