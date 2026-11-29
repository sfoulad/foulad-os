# Release and QA runbook (cloud sessions)

How a Sedra Core change goes from a cloud development session to production, and how production is accepted,
without any cloud session holding a production credential. Production acceptance runs only in GitHub Actions
(`.github/workflows/foulad-production-acceptance.yml`), with dedicated QA credentials stored as secrets of the
GitHub environment `production-qa`.

| Stage | Where | Credentials |
| --- | --- | --- |
| 1. Development | Claude Code cloud session (SessionStart hook) | local only (local `FOULAD_DEV_AUTH_SECRET`, never the production value) |
| 2. Local QA (release candidate) | same session: `medusa build`, RC on port 9177, local suites | local only |
| 3. Deployment | fast-forward `foulad/main`; Railway auto-deploys; wait on the GitHub commit status | GitHub push access only |
| 4. Post-deploy validation | GitHub Actions `foulad-production-acceptance`, approved by the owner | environment secrets, released only to `foulad/main` after approval |

## 1. Development

The SessionStart hook (`foulad/tools/cloud/session-start.sh`, branch `chore/cloud-session-setup`, PR #29) runs only
when `CLAUDE_CODE_REMOTE=true`. It starts Postgres and Redis, runs `medusa db:migrate`, seeds an empty database
(`seed:demo` plus the one-time data scripts), starts `medusa develop` on :9000 (log `/tmp/sedra-backend.log`) and
refreshes the QA fixtures (`qa-fixtures.mjs`, using the session's **local** `FOULAD_DEV_AUTH_SECRET`). It never
fails the session; problems are reported in one line and in `/tmp/sedra-session-start.log`.

The local seed writes `foulad/apps/backend/.seed-secrets.json` (mode 600). That file is local-only and is
**not** the production secrets file.

## 2. Local QA: the release candidate on port 9177

### What the Mac session did

Findings from the repository (all fetched branches, `foulad/docs`, `foulad/docs/handoff/`, scripts, package.json):

- Port 9177 appears in two places only: the port registry of `foulad/tools/e2e/README.md` on
  `chore/e2e-fixture-isolation` (58245294e9, "Onboarding session | 9177"), and the handover
  `foulad/docs/handoff/onboarding-release-2026-11-30.md` on `wip/onboarding-invitations-2026-11-30`
  ("Local RC: build `foulad/apps/backend`, start on port 9177 against local Postgres/Redis, and run the local
  suites"). No start script for 9177 is committed anywhere; `foulad/apps/backend/package.json` has only
  `build` (`medusa build`), `start` (`medusa start`), `dev` (`medusa develop`). "RC" in the repository otherwise means
  upstream Medusa's changeset RC mode, unrelated.
- The Mac ran several backends side by side (Lead 9000, Payments 9100, Address 9200, MCP 9300, onboarding session
  9177, workstreams 9400-9499), all on the Docker dev stack `foulad/infra/docker-compose.dev.yml`
  (Postgres `127.0.0.1:55432`, Redis `127.0.0.1:56379`). Under the fixture-isolation rules, a backend that runs the
  write suites while others are tested gets **its own database**, cloned by `foulad/tools/e2e/clone-db.sh
  foulad_os_<workstream>` (`docker exec` into `foulad-os-dev-postgres-1`, `pg_dump -Fc | pg_restore`; never touches
  `foulad_os`), its own Redis db index, and exports the same `DATABASE_URL` to the suites (locks and SQL helpers
  follow it). Those per-run fixtures (`lib/fixtures.mjs`, `RUN_ID`, locks) are on `chore/e2e-fixture-isolation`,
  not yet on `foulad/main`.
- So the Mac RC was: `medusa build` of the branch, then the built server started on 9177 (development mode, so
  developer sessions are unrestricted) against the local Docker Postgres/Redis, probably on a cloned database,
  then the local suites from the handover (`onboarding-acceptance.mjs` 32 checks, `core-acceptance`,
  `app-acceptance`, `customer-accounts-acceptance`, `payments-acceptance`, registry unit tests) with
  `BASE_URL=http://localhost:9177`. The exact command line was never committed; treat the cloud procedure below as
  the canonical one.

### Cloud equivalent

There is no Docker in the cloud container; Postgres and Redis are the services the SessionStart hook started.
`onboarding-acceptance.mjs` runs its SQL through `psql "$DATABASE_URL"` when `DATABASE_URL` is set (commit
f30ebe7477), so no container is needed.

```bash
cd foulad/apps/backend
npx medusa build
# optional, the cloud counterpart of clone-db.sh: a throwaway copy for the RC (the dev backend keeps foulad_os)
createdb -h 127.0.0.1 -U foulad foulad_os_rc && pg_dump -h 127.0.0.1 -U foulad -Fc foulad_os | pg_restore -h 127.0.0.1 -U foulad -d foulad_os_rc --no-owner
cd .medusa/server && ln -sfn ../../node_modules node_modules
# NODE_ENV=development is required: `medusa start` defaults to production, which confines developer sessions
# (no platform admin, test businesses only) and the local suites need the unrestricted local behaviour.
NODE_ENV=development PORT=9177 DATABASE_URL=postgres://foulad:foulad_dev_only@127.0.0.1:55432/foulad_os_rc \
  REDIS_URL=redis://127.0.0.1:56379/7 nohup npx medusa start > /tmp/sedra-rc-9177.log 2>&1 &
until curl -sf localhost:9177/health; do sleep 2; done
```

(Use the host, port and user your session's Postgres actually listens on; without the clone, drop the
`DATABASE_URL`/`REDIS_URL` overrides and the RC shares the dev database.)

Then, one at a time, from `foulad/tools/e2e`:

```bash
export BASE_URL=http://localhost:9177 SECRETS=../../apps/backend/.seed-secrets.json DEV_AUTH_SECRET="$FOULAD_DEV_AUTH_SECRET" \
  SUPERADMIN_EMAIL=superadmin@foulad-os.test DATABASE_URL=<the RC's DATABASE_URL>
node onboarding-acceptance.mjs && node core-acceptance.mjs && node app-acceptance.mjs \
  && node customer-accounts-acceptance.mjs && node payments-acceptance.mjs
(cd ../../apps/backend && npx jest --forceExit src/lib/foulad)
```

Shared-database drift can fail the QA Shop checkout tests: reset `delivery_address_enforcement` to `warn` first.
Stop the RC when done (`kill` the `medusa start` process) and drop `foulad_os_rc` if you cloned it.

Then the boundary guard: `bash foulad/tools/guard/upstream-boundary.sh HEAD` must report no Medusa file modified.

## 3. Deployment

1. Fast-forward `foulad/main` to the tested branch tip (no merge commit, no force push):
   `git push origin <sha>:foulad/main`.
2. Railway auto-deploys pushes to `foulad/main` that touch `foulad/apps/backend/**`. Wait for the deployment of
   **that** commit. No Railway token is needed: Railway's GitHub integration posts a commit status
   `Sedra - sedra-backend` (and a GitHub deployment `Sedra / production`):

   ```bash
   SHA=$(git rev-parse HEAD)
   for i in $(seq 1 60); do
     s=$(gh api "repos/sfoulad/sedra/commits/$SHA/statuses?per_page=100" --jq '[.[]|select(.context=="Sedra - sedra-backend")][0].state // "none"')
     echo "$s"; [ "$s" = success ] && break; [ "$s" = failure -o "$s" = error ] && exit 1; sleep 30
   done
   ```

   The owner-side equivalent with the Railway CLI is
   `railway deployment list --service sedra-backend --limit 1 --json | jq -r '.[0] | .status + " " + .meta.commitHash'`
   (expect `SUCCESS <sha>`). Cloud sessions should not need `RAILWAY_TOKEN` for this.

## 4. Post-deploy validation (GitHub Actions)

Run **Actions → foulad-production-acceptance → Run workflow** on `foulad/main` (or `gh workflow run
foulad-production-acceptance.yml --ref foulad/main -f suites=all`). A cloud session may dispatch it: nothing runs
with secrets until the owner approves.

1. `preflight` (no secrets): refuses any ref but `foulad/main`, prints the workflow file's sha256 and the last
   commits that changed the workflow and `foulad/tools/e2e`, then waits for the Railway status of the commit
   (`wait_for_deploy=true`; use `false` for a commit without backend changes).
2. The owner reads the preflight summary and approves the `production-qa` deployment.
3. `acceptance` runs sequentially, one suite per step, each with only the variables it reads (table below):
   checklist (`onboarding-checklist-production`, `mcp-merchant-acceptance-production`, `prod-claude-flow` only if it
   is ever committed), then the regression (`compat-check`, `onboarding-prod-acceptance`, `address-acceptance`,
   `core-acceptance`, `app-acceptance`, `customer-accounts-acceptance`, `booking-acceptance`,
   `merchant-ai-acceptance`, `offline-payments-acceptance`, `payments-acceptance`). A failing suite does not stop the
   following ones; the job fails at the end.
4. Expected results (last known): checklist A1-A20 18 PASS + 2 OWNER-ONLY (A2, A3), S1-S6 PASS; MCP 5 PASS
   (M1, M2, M5, M6, M7), NOT CONFIGURED M3/M4, NOT AVAILABLE M8; every regression suite passes.
5. Report to the owner, keeping the automated results separate from MANUAL real-merchant acceptance (the 5 manual
   Claude iPhone steps printed by the MCP suite).

`onboarding-qa-production.mjs` (consumes single-use production invitations) is intentionally not in the workflow.

## Credential matrix (production)

Every suite also reads `BASE_URL` (`https://api.sedra.one`). None needs `DATABASE_URL` in production (booking's SQL
time travel runs only against localhost). `PLATFORM_ADMIN_TESTS` must never be `1` in production (the workflow sets
`0`). `SUPERADMIN_EMAIL` / `QA_OWNER_EMAIL` are left at their default `superadmin@foulad-os.test`, a reserved test
identity that production confines to test businesses (not a platform admin).

| Suite | Env vars read | `SECRETS` file fields read |
| --- | --- | --- |
| onboarding-checklist-production | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS=1` | none (parses the file only); signs in `qa-sedra-reviewer@example.com` and fresh `qa-sedra-checklist-<run>@example.com` |
| mcp-merchant-acceptance-production | `DEV_AUTH_SECRET`, `GATEWAY` (default `https://mcp.sedra.one`), `QA_OWNER_EMAIL` | none (no `SECRETS`) |
| prod-claude-flow.mjs | not in the repository on any fetched branch (Mac-local, untracked); the MCP suite covers the Claude flow | — |
| compat-check | `DEV_AUTH_SECRET`, `SECRETS`, `SUPERADMIN_EMAIL`, `COMPAT_TENANT`, `COMPAT_BOOKING_TENANT`, `PLATFORM_ADMIN_TESTS` | `tenants.qa-shop.publishable_key` (production uses the public Midad key built in) |
| onboarding-prod-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS` | `tenants.qa-shop.publishable_key`, `api_clients.operator.token` |
| address-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL` | `tenants.qa-shop.publishable_key`, `api_clients.operator.token` |
| core-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL`, `PLATFORM_ADMIN_TESTS` | `tenants.*.publishable_key`; refuses `foulad-store`; checks `midad-store` only if listed |
| app-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL`, `PLATFORM_ADMIN_TESTS`, `REPORT` | `tenants.{qa-shop,qa-market}.{publishable_key,region_id}`, `vendors.qa-vendor-a.owner_email`, `api_clients.operator.token`; refuses any tenant outside qa-shop, qa-market, noqat, arab-backup, foulad-market |
| customer-accounts-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS` | `tenants.qa-shop.publishable_key`, `api_clients.operator.token` |
| booking-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL`, `PLATFORM_ADMIN_TESTS`, `REPORT`, (`DATABASE_URL` local only) | `tenants.{qa-shop,noqat,qa-market}.publishable_key` |
| merchant-ai-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL` | `api_clients.operator.token` |
| offline-payments-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL` | `tenants.qa-shop.publishable_key`, `api_clients.operator.token` |
| payments-acceptance | `DEV_AUTH_SECRET`, `SECRETS`, `ALLOW_DEMO_MUTATIONS`, `SUPERADMIN_EMAIL`, `PLATFORM_ADMIN_TESTS` | `tenants.noqat.publishable_key`; same tenant allow-list as app |

So production acceptance needs exactly **two** credentials: the developer/QA sign-in secret, and the operator API
client token (`api_clients.operator`, seeded as "QA operator (QA Shop + Noqat)": all scopes except
`payments:sensitive`, manager on qa-shop, viewer on noqat). Publishable keys are public; region ids and the
vendor email are identifiers.

### What the production `FOULAD_DEV_AUTH_SECRET` grants

Production has `NODE_ENV=production`, so `devSessionsRestricted()` is true and the secret grants only:

- `POST /sedra/app/auth/dev`: sign-in for **reserved test emails only** (`*.test`, `*.example`, `*.localhost`,
  `example.com/net/org`), creating the account if needed; never a platform admin (the super-admin bootstrap is
  skipped for restricted dev sessions); every request of such a session is passed through
  `confineToTestBusinesses()`, which drops memberships and vendor scopes of non-test businesses and forces
  `platformAdmin: false`. Refresh tokens of these sessions live 60 days, access tokens 30 minutes.
- Customer and merchant email sign-in (`x-sedra-dev-secret`): the one-time code is returned instead of mailed, test
  emails only.
- Developer phone verification: fictional `+1 NXX 555-01XX` numbers only.
- `GET /sedra/app/diagnostics/client-ip`: the caller's own client-IP view.

It is therefore effectively a QA-scoped credential: it can create and act as test identities and change test
businesses (bounded by the QA invitation limits), but cannot reach a real account or real business data. Its
safety rests on `NODE_ENV=production` staying set on Railway; the backend change below removes that dependency.

## Recommended design and residual risks

**Run it here, in the public `sfoulad/sedra`, behind the `production-qa` environment.** The private
`sfoulad/sedra-internal-contracts` would hide the logs, but on GitHub Free a private repository has no environments,
environment secrets, required reviewers or deployment-branch rules: the secrets would be repository secrets that
any workflow on any branch, pushed by anyone with write access (including automation), can read. In the public
repository the secrets are released only to jobs on `foulad/main`, and only after the owner approves the run.
Public repositories also have unlimited standard-runner minutes, so there is no quota to exhaust (a private repo
would draw from the 2,000 free minutes a month; a full run is roughly 30-60 minutes).

Controls in the workflow: `workflow_dispatch` / `workflow_call` only (no `pull_request`, `pull_request_target`,
`push`, `schedule`, so forks never see secrets); `if: github.repository == 'sfoulad/sedra'`; `permissions: {}` at
the top and `contents: read` (plus `statuses: read` for the no-secret preflight); actions pinned to commit SHAs;
`persist-credentials: false`; concurrency group `sedra-production-acceptance` (never two runs in parallel;
production rate limits key on the client IP); secrets materialised to a mode-600 file under `$RUNNER_TEMP`,
validated (only test tenants, no seed passwords) and shredded at the end; every sensitive scalar of the file and
every runtime token seen in output (`eyJ...` JWTs, `fos_*`/`sdr_*` credentials) is `::add-mask::`ed; reports are
uploaded only after redaction and a leak scan, kept 7 days.

**Log redaction.** The suites print failure details with up to ~200 characters of response bodies (over 300
places), which can contain access or refresh tokens, connect codes, OAuth codes, one-time email codes and emails.
Every suite's stdout and stderr is piped through the redactor, which replaces known secret values, JWTs,
`fos_*`/`sdr_*` tokens, `Bearer` values, JSON fields named `*token`, `*secret`, `password`, `connect_code`,
`test_code`, `code_verifier`, `authorization`, `cookie`, `api_key`, `key_hash`, `refresh`, OAuth query parameters
(`code`, `token`, `access_token`, `refresh_token`, `code_verifier`, `secret`, `s`, `csrf`; `state` is kept), every email outside reserved test domains, every phone number outside the
fictional range and any 40+ character opaque string (Medusa ids are kept), and neutralises lines that start with
`::` so a response body can never issue a workflow command. Proposed follow-up (suite change, not in this PR): an
`E2E_QUIET=1` mode in `foulad/tools/e2e` that prints only status and reason code for failures.

Residual risks:

- Logs and artifacts are public (artifacts to any signed-in GitHub user). A redaction miss is world-readable. The
  worst case is a test-identity token (30-minute access, 60-day refresh) acting on test businesses. Delete a run's
  logs if in doubt (run page → ⋯ → Delete all logs) and revoke the identity's sessions.
- Logs reveal test-business internals (policy state, reason codes, endpoint shapes, QA identity names).
- The approval gate is only as strong as the reviewer: anyone who can push to `foulad/main` (cloud sessions do,
  for deployment) can change the workflow; the reviewer must compare the workflow sha256 in the preflight summary
  with the last approved run. If cloud sessions' GitHub credentials act as the owner, they could in principle
  approve their own pending deployment through the API; the Claude GitHub proxy currently refuses the environments
  API, but approve only in the GitHub UI and treat an approval you did not make as an incident.
- `workflow_call` from a post-deploy job in this repository inherits the same environment gate.

## Railway secrets stay in Railway

- **(b) Railway token in GitHub: rejected.** The Railway project token is scoped to the `production` environment
  but reads every variable there (`DATABASE_URL`, `JWT_SECRET`, `APP_JWT_SECRET`, `COOKIE_SECRET`,
  `SEDRA_SECRETS_KEY`, `MCP_GATEWAY_SHARED_SECRET`, `EDGE_API_KEY`, APNs key, `FOULAD_ADMIN_PASSWORD`, ...) and can
  change variables and deploy. A leak is a full production compromise. For the same reason, remove
  `RAILWAY_TOKEN` (and the Cloudflare API token) from the cloud development environment once this workflow is in
  use: deployment can be awaited through the GitHub commit status (section 3).
- **(a) Dedicated QA credential in GitHub only: recommended.**
  - *Interim (no backend change):* `SEDRA_QA_AUTH_SECRET` (GitHub) must equal Railway `FOULAD_DEV_AUTH_SECRET`,
    because that is what production checks. Rotate it when creating the GitHub secret (it has passed through Mac
    shells), so the owner sets one fresh value in both places.
  - *Target (proposed backend change, not implemented):* a QA-only secret whose **hash** lives in Railway, so no
    usable credential is duplicated:
    1. New Railway variable `SEDRA_QA_AUTH_SECRET_SHA256` = lowercase hex SHA-256 of a 32-byte random secret; the
       secret itself only in the GitHub environment secret `SEDRA_QA_AUTH_SECRET`.
    2. One helper in `foulad/apps/backend/src/lib/foulad/app-auth.ts`, `qaSecretMatches(secret)`: true when
       `sha256(secret)` equals `SEDRA_QA_AUTH_SECRET_SHA256` (constant-time compare, secret at least 32 chars).
       `assertDevSecret` / `devSecretMatches`, the customer/merchant email `testCode()`, the developer phone
       verifier and the client-IP diagnostics accept `devSecretMatches(s) || qaSecretMatches(s)`.
    3. A session or code obtained with the QA secret is **always** restricted, whatever `NODE_ENV` says: test emails
       only, `confineToTestBusinesses()`, never platform admin, fictional phone numbers only. Sessions are recorded
       with provider `dev` and device name prefixed `qa:` (or a `qa` flag) for audit, and the QA secret is
       rate-limited per IP like other sign-ins.
    4. Production then unsets `FOULAD_DEV_AUTH_SECRET` (the dev sign-in route stays a 404 for everyone without the
       QA secret); local and CI keep `FOULAD_DEV_AUTH_SECRET`. The workflow is unchanged: it already maps
       `SEDRA_QA_AUTH_SECRET` to the suites' `DEV_AUTH_SECRET`.
    5. Unit tests: QA secret accepted only when the hash is set; QA sessions confined even with
       `NODE_ENV=development`; wrong or short secrets rejected; dev secret behaviour unchanged.
  - The operator token (`api_clients.operator.token`) is not a Railway variable: only its hash is in the database.
    It stays only in the GitHub secret.

## Missing-secrets inventory

| Name | Purpose | Needed by | Storage | Created by | Rotation |
| --- | --- | --- | --- | --- | --- |
| `SEDRA_QA_AUTH_SECRET` | QA sign-in secret passed to the suites as `DEV_AUTH_SECRET` | every production suite | GitHub environment secret (`production-qa`) | owner | Interim: rotate together with Railway `FOULAD_DEV_AUTH_SECRET` (same value, one redeploy). Target: new random value + new hash in Railway. Rotate on any suspected log leak and at least quarterly. |
| `SEDRA_PROD_SEED_SECRETS_JSON` | the production `.seed-secrets.prod.json`, minimised, as base64 of compact JSON (raw JSON also accepted) | all suites that read `SECRETS` | GitHub environment secret (`production-qa`) | owner (from the Mac copy) | Rotate the operator token by re-issuing the `operator` API client credential (revoke the old one), then update the secret. Publishable keys only change if re-created. |
| `FOULAD_DEV_AUTH_SECRET` (existing) | backend check for developer sign-in | backend (production) | Railway variable (stays there) | owner | Interim: same value as `SEDRA_QA_AUTH_SECRET`. Target: unset in production after the backend change. |
| `SEDRA_QA_AUTH_SECRET_SHA256` (proposed) | hash of the QA secret, checked by the backend | backend (production) | Railway variable | owner, after the backend change ships | with `SEDRA_QA_AUTH_SECRET` |
| `GOOGLE_WEB_CLIENT_ID`, `APPLE_SERVICES_ID`, email provider (MCP gateway) | direct sign-in on the MCP authorize page (checks M3/M4) | MCP gateway feature, not CI | Worker variables/secrets | owner (feature decision) | provider rules |
| Railway token, Cloudflare API token, `DATABASE_URL`, seed passwords (`platform_admin`, `midad_owner`, `isolation_owner`), `SUPERADMIN_EMAIL`, `PLATFORM_ADMIN_TESTS` | — | not needed | **not stored in GitHub**; remove `RAILWAY_TOKEN` and `CLOUDFLARE_API_TOKEN` from the cloud development environment | owner | — |

Also check once (owner, Railway dashboard): `NODE_ENV` of `sedra-backend` is `production`, and the cloud development
environment's `FOULAD_DEV_AUTH_SECRET` is **not** the production value (it should be a local-only value).

### The secrets file (`SEDRA_PROD_SEED_SECRETS_JSON`)

Required key paths (the workflow refuses the file if one is missing, if it lists any tenant other than qa-shop,
qa-market, noqat, arab-backup, foulad-market, or if it contains `platform_admin`, `midad_owner` or
`isolation_owner`):

```
tenants.qa-shop.publishable_key     tenants.qa-shop.region_id     (tenant_id optional)
tenants.qa-market.publishable_key   tenants.qa-market.region_id
tenants.noqat.publishable_key
vendors.qa-vendor-a.owner_email
api_clients.operator.token
```

Make it on the Mac from the existing production file, without printing it, and paste it into the secret form:

```bash
jq -c '{
  tenants: (.tenants | with_entries(select(.key | IN("qa-shop","qa-market","noqat","arab-backup"))
                       | .value |= {publishable_key, region_id, tenant_id})),
  vendors: { "qa-vendor-a": { owner_email: .vendors["qa-vendor-a"].owner_email } },
  api_clients: { operator: { token: .api_clients.operator.token } }
}' .seed-secrets.prod.json | base64 | tr -d '\n' | pbcopy
```

The workflow decodes it in memory, validates it, `::add-mask::`s every sensitive value, writes
`$RUNNER_TEMP/qa/seed-secrets.json` with mode 600 (under `umask 077`), passes its path as `SECRETS`, and shreds it
in an `always()` step at the end.

## Owner steps (values are never shown or pasted in chat)

1. **Create the environment.** github.com/sfoulad/sedra → Settings → Environments → New environment →
   `production-qa`.
2. **Reviewers.** Required reviewers → add `sfoulad` (and a second person if you have one; then also tick "Prevent
   self-review"). Leave "Allow administrators to bypass" **off**.
3. **Branch rule.** Deployment branches and tags → Selected branches and tags → add the rule `foulad/main` (branch).
4. **Rotate the QA secret.** Generate a value on your own machine: `openssl rand -base64 48 | tr -d '\n=+/' | cut -c1-48 | pbcopy`.
   Railway → Sedra → production → sedra-backend → Variables → `FOULAD_DEV_AUTH_SECRET` → paste (this redeploys;
   wait for SUCCESS). Then in `production-qa` → Environment secrets → Add secret `SEDRA_QA_AUTH_SECRET` → paste.
   Clear the clipboard.
5. **Secrets file.** Run the `jq ... | base64 | pbcopy` command above on the Mac, then Add secret
   `SEDRA_PROD_SEED_SECRETS_JSON` → paste. Optionally rotate the operator credential first.
6. **Remove production credentials from cloud sessions.** claude.ai → the cloud environment → remove
   `RAILWAY_TOKEN` and `CLOUDFLARE_API_TOKEN`; make sure its `FOULAD_DEV_AUTH_SECRET` is a local-only value.
7. **Verify** `NODE_ENV=production` on `sedra-backend` in Railway.
8. **First run.** Merge this PR, then Actions → foulad-production-acceptance → Run workflow (foulad/main,
   `suites=all`). Read the preflight summary, note the workflow sha256, approve the `production-qa` deployment.
9. Later, after the backend change: create the hash variable `SEDRA_QA_AUTH_SECRET_SHA256` in Railway
   (`printf %s "<secret>" | shasum -a 256` on your machine, with a new secret also stored as
   `SEDRA_QA_AUTH_SECRET`), confirm a green run, then delete `FOULAD_DEV_AUTH_SECRET` from Railway production.
