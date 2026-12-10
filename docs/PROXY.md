# Owner-key mode

There are two ways to supply model and search keys:

| `IS_SETTINGS_ON` | Key fields | Who pays | Where the key lives |
|---|---|---|---|
| `true` | in Settings | each visitor | their browser |
| `false` | absent | the owner | Cloudflare Worker secrets |

The flag is required; a build without it fails.

## Diagnostics flag

`DEBUG_UI` is a Worker variable, not a build flag: the page asks `/debug` once
per load. It controls the CV's years line, the `What` plan block (field, tracks,
exclusions), the run funnel and the reject reasons. It is `"false"` in
`wrangler.jsonc`, the production setting.

The answer is true only when `DEBUG_UI` is `"true"` **and** the caller's
`CF-Connecting-IP` appears in `DEBUG_IPS`, a comma-separated allowlist. The
allowlist is a secret, not config, so it stays out of the repository and
survives deploys:

```bash
npx wrangler secret put DEBUG_IPS   # e.g. 2a0d:6fc0:315:e800::/64,203.0.113.7
```

With the list empty, nobody sees diagnostics. There is no query-parameter
override; the local dev and preview servers answer `/debug` with true instead.

The second mode uses the Worker proxy in `src/worker/`. The browser calls
`/api/llm` and `/api/search`; the Worker adds the key and forwards to the
provider. **No key is compiled into `dist/web`.**

## ATS proxy

`/api/ats` is not owner-specific: every mode uses it for hosts that send no CORS
headers. It forwards GET, and POST for Workday's POST-only listing endpoint, and
only to an allowlist:

- `jobs.workable.com`, `apply.workable.com`, `api.smartrecruiters.com`
- `*.careers.hibob.com`, with the tenant header added from the hostname
- `*.myworkdayjobs.com`

Every other host is rejected with `400`. No key is involved and nothing is
stored.

OpenCode Go requires `x-opencode-session` for routing and prompt caching. The
page sends one per load; the Worker forwards it when it looks like an id and
generates one otherwise, so a request can never go upstream without it.

## Configure owner mode

### 1. Build flag

Set the repository secret:

```bash
gh secret set IS_SETTINGS_ON --body false
```

The deploy workflow passes it to `npm run build:web`. With `false`, the site
removes the key fields and the engine uses the proxy.

### 2. Worker secrets

The deploy workflow syncs them from GitHub when `IS_SETTINGS_ON=false`:
`OPENCODE_API_KEY` becomes `OWNER_LLM_KEY`, `SERPER_API_KEY` becomes
`OWNER_SEARCH_KEY`, and the `LLM_MODEL` variable becomes `OWNER_LLM_MODEL`.
Providers come from `OWNER_LLM_PROVIDER` / `OWNER_SEARCH_PROVIDER` repository
variables. `OWNER_SEARCH_CX` is not synced; set it by hand for Google.

To set them by hand instead:

```bash
npx wrangler secret put OWNER_LLM_PROVIDER   # anthropic | openai | deepseek | opencode
npx wrangler secret put OWNER_LLM_MODEL      # e.g. deepseek-chat
npx wrangler secret put OWNER_LLM_KEY
npx wrangler secret put OWNER_SEARCH_PROVIDER # serper | google
npx wrangler secret put OWNER_SEARCH_KEY
npx wrangler secret put OWNER_SEARCH_CX       # only for google
```

They are stored by Cloudflare, not in the repository and not in the bundle.

### 3. Deploy

Push a `v*` tag. The deploy workflow builds with the flag, bundles the Worker,
and uploads the assets. `wrangler.jsonc` sends `/api/llm` and `/api/search` to
the Worker and everything else to `dist/web`.

## Security

**The proxy is a public endpoint.** Anyone who can load the site can call it and
spend the owner's key. Protect it before sharing the URL:

- put **Cloudflare Access** in front of the Worker, or
- add a Cloudflare rate-limiting rule, or
- keep the site private.

Keys in Worker secrets are not exposed to the browser, but they fund every
request. Rotate them like any shared credential.

## Local owner mode

`IS_SETTINGS_ON=false npm run build:web` builds the hidden-settings site, but
`vite preview` has no proxy. Use Wrangler for the full path:

```bash
npm run build:web
npx wrangler dev
```

## What this changes

- The site is no longer serverless-only: the Worker proxies model and search
  calls in owner mode and the allowlisted ATS hosts in every mode.
- Owner mode has no per-user quota; add Access/rate limits or accept the cost.
- Per-user mode is unchanged: Settings visible, direct provider calls.
