# Deployment

The site deploys from GitHub Actions **when a version is tagged**, not on every
merge. It is live at <https://jobpilot.michael-avoyan.workers.dev>. Tests run before the deploy; a pull request never receives the Cloudflare
token.

```
version PR merged → tag vX.Y.Z on main → deploy workflow
                                      → tests, build, wrangler deploy
```

The tag must be on `main`, and the release workflow must accept it; the deploy
workflow checks ancestry again rather than trusting the tag.

## One-time setup

### 1. Keep the Cloudflare Git integration off

The Worker was originally connected to the repository, which made Cloudflare
deploy every push. It is disconnected now: the GitHub workflow is the only
deployer. If it is ever reconnected, **Settings → Build → disconnect the Git
repository**, or both systems will deploy.

### 2. Create a Cloudflare API token

Dashboard → **My Profile → API Tokens → Create Token → Edit Cloudflare Workers**.
Scope it to your account. It needs:

- **Account → Workers Scripts → Edit**
- **Account → Account Settings → Read**

Copy the token once; it is not shown again.

Find the **Account ID** in the dashboard URL or under Workers & Pages.

### 3. Store both as repository secrets

```bash
gh secret set CLOUDFLARE_API_TOKEN
gh secret set CLOUDFLARE_ACCOUNT_ID
```

Or GitHub → Settings → Secrets and variables → Actions.

They are read only by `.github/workflows/deploy.yml`, which runs on a `v*` tag
and on manual dispatch — never on `pull_request`.

## Owner-key mode

Set the repository secret `IS_SETTINGS_ON=false` to use keys stored in Worker
secrets: Settings keeps its panel but loses the key fields, and the keys never
enter the bundle. The build flag is passed by the deploy workflow.

The deploy also syncs the owner values from GitHub to the Worker:

| Worker secret | Source |
|---|---|
| `OWNER_LLM_PROVIDER` | repository variable `OWNER_LLM_PROVIDER` |
| `OWNER_LLM_MODEL` | repository variable `LLM_MODEL` |
| `OWNER_LLM_KEY` | secret `OPENCODE_API_KEY` |
| `OWNER_SEARCH_PROVIDER` | repository variable `OWNER_SEARCH_PROVIDER` |
| `OWNER_SEARCH_KEY` | secret `SERPER_API_KEY` |

So rotating the GitHub secret is enough; the next deploy updates the Worker.
The sync runs only when `IS_SETTINGS_ON=false`.

`DEBUG_IPS` is not synced — it is set once by hand and survives deploys:

```bash
npx wrangler secret put DEBUG_IPS   # e.g. 2a0d:6fc0:315:e800::/64
```

`DEBUG_UI` lives in `wrangler.jsonc` and applies on the next deploy. Setup, security and local use
are in [`PROXY.md`](./PROXY.md).

## Cutting a version

1. Bump `package.json`, add `docs/releases/vX.Y.Z.md`, merge the release PR.
2. Tag that commit on `main` and push the tag:
   ```bash
   git tag -a vX.Y.Z -m "JobPilot X.Y.Z"
   git push origin vX.Y.Z
   ```
3. The release and deploy workflows run from the tag. The release publishes the
   notes; the deploy ships `dist/web`.

## What happens on a deploy

```
npm ci
npm test          # typecheck + the Node suite
npm run test:ui   # component tests
npm run build:web # dist/web
npx wrangler@4.170.0 deploy
```

The deploy is serialized (`deploy-production`); a second push waits rather than
overlapping.

## Manual deploy

Actions → **deploy** → Run workflow, or:

```bash
npm run build:web
npx wrangler@4.170.0 deploy
```

A local deploy needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the
environment.

## Rollback

Cloudflare keeps versions. Either use the dashboard (Worker → Deployments →
Rollback), or:

```bash
npx wrangler rollback
```

The database is in each visitor’s browser, so a rollback changes only the code.

## Verify

```bash
curl -sI https://jobpilot.michael-avoyan.workers.dev/ | grep -i cross-origin
```

The two COOP/COEP headers must be present, or SQLite in OPFS will not start.
