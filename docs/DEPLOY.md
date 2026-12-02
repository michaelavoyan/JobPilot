# Deployment

The site deploys from GitHub Actions on every push to `main`. Tests run before
the deploy; a pull request never receives the Cloudflare token.

## One-time setup

### 1. Turn off the Cloudflare Git integration

The Worker is currently connected to the repository in Cloudflare, so both
Cloudflare and GitHub would deploy every push. In the Worker: **Settings →
Build → disconnect the Git repository** (or disable automatic deployments).
The GitHub workflow becomes the only deployer.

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

They are read only by `.github/workflows/deploy.yml`, which runs on `push` to
`main` and on manual dispatch — never on `pull_request`.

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
