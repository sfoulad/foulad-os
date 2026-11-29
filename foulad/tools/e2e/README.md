# Sedra end-to-end suites

Black-box HTTP suites for the Sedra backend (`*-acceptance.mjs`, `compat-check.mjs`) plus the MCP gateway tests in
`foulad/apps/mcp-gateway/test`. They write only to test businesses (qa-shop, qa-market, noqat, arab-backup) and test
identities (`@example.com`, fictional `+1 NXX 555-01XX` numbers). `qa-fixtures.mjs` creates those fixtures where the
seed cannot run.

```
BASE_URL=http://localhost:9000 SECRETS=../../apps/backend/.seed-secrets.json DEV_AUTH_SECRET=... \
DATABASE_URL=<the backend's DATABASE_URL> node core-acceptance.mjs
```

## Running suites side by side

Several backends (different branches, different ports) and several agents run these suites at the same time. A run
must never depend on, or break, another run. The rules below and `lib/fixtures.mjs` make that hold.

### 1. One database per concurrent backend

Platform-wide settings (onboarding and delivery-address policies, plans, the vending machine) cannot be split per
run. A backend that runs the write suites while others are being tested gets its own copy of the database:

```
foulad/tools/e2e/clone-db.sh foulad_os_<workstream>      # pg_dump | pg_restore copy; never touches foulad_os
# foulad/apps/backend/.env of that worktree:
DATABASE_URL=postgres://...@127.0.0.1:55432/foulad_os_<workstream>
REDIS_URL=redis://127.0.0.1:56379/<n>                       # own Redis db index too (events, jobs, rate limits)
```

Export the same `DATABASE_URL` when running the suites: the advisory locks are keyed by it, and the SQL helpers of
`booking-acceptance.mjs` (hold expiry) and `onboarding-acceptance.mjs` (dates, phone numbers) edit that database only.

### 2. Conventions for every suite

- **Name what you create after the run.** `RUN_ID` (env `E2E_RUN_ID`, otherwise random) is in every handle, title,
  email, SKU and idempotency key a run creates (`runTag()`, `runEmail()`).
- **Never pick "the first item".** Use what the run created (`createRunProduct()`), or a seeded fixture by its stable
  handle (`productByHandle()`, e.g. `qa-shop-gan-charger-65w`). Lists contain other runs' drafts, sold-out items and
  products that are being deleted. The charger, USB-C cable and smart plug are also stocked in the simulated vending
  machine (a second stock location), so per-channel stock comparisons use a run product instead.
- **Page through directories.** Test businesses, customers and orders grow with every run; never assume the first
  page of 100 contains what you look for (follow `next_cursor`, or filter by handle / `q`).
- **Stock is relative to reservations.** Open orders of other runs hold reservations. Top a seeded fixture up with
  `ensureAvailable()` (stocked = reserved + needed), never to a fixed number, and assert that adding to the cart worked.
- **Clean up in `finally`.** `cleanup()` collects undo steps: delete the run's products (through an approval the test
  admin approves), cancel its open orders (releases reservations), remove invited members, revoke AI connections and
  credentials, reject approval requests it leaves open, delete delivery options and domains it added.
- **Restore every shared setting in `finally`,** under its lock (below): website address and draft, modules,
  entitlement overrides, participations, policies, the block-322 area name, billing plan.
- **Assert on your own entities.** Find your order by id, filter by your vendor ids, look for your own audit ids.
  Global totals are compared on a stable snapshot (`consistentRead()`): read A, read B, read A again, retry until A
  did not move.
- **Shipping options:** `stableShippingOption()` never returns an option another run created and will delete.

### 3. Locks for shared settings

`withLock(name, fn, { mode })` / `holdLock(name, { mode })` are reader/writer advisory locks: lock files in
`$TMPDIR/sedra-e2e-locks/<database>/`, released on exit, stale holders (dead pid, older than 45 min) are removed,
waiting times out after 20 min (`E2E_LOCK_TIMEOUT_MS`) with a failing check rather than a silent skip. A suite that
changes the setting takes it `exclusive`; suites that only depend on it take it `shared`. Locks are re-entrant, and
asking for exclusive while holding shared waits for the other holders.

| Lock (`LOCKS.*`) | Exclusive (changes it) | Shared (depends on it) |
| --- | --- | --- |
| `platformPolicy` | onboarding-acceptance (whole run), address-acceptance (enforce check, initial reset) | acceptance, core, customer-accounts, offline-payments, gateways, app, payments, address, onboarding-prod, onboarding-qa-production |
| `qaShopWebsite` | core (website address), merchant-ai (draft, write tools), app (website, publish, rollback) | |
| `qaShopModules` | booking (module gate check) | booking (rest of run), merchant-ai (bookings reads) |
| `qaShopParticipation` | app (participation checks), booking (marketplace booking) | |
| `qaMarketModules` | app (module off/on, entitlement override) | app (rest of run), booking (marketplace booking) |
| `qaShopOfflineMethods` | offline-payments (settings + checkout offer), `ensureQaOfflineMethods()` | |
| `qaShopTapAccount` | gateways-acceptance (whole run) | |
| `noqatBilling` | payments-acceptance (whole run) | |
| `vendingMachine` | acceptance (vending checks), qa-fixtures (machine stock) | |
| `addressBlock322` | address (area curation) | |
| `qaShopMedia` | core (merchant upload), merchant-ai (import, upload, delete) | |

## Port registry (local machine)

| Who | Backend | MCP gateway (`wrangler dev --port`) | Gateway inspector | Tap stand-in (`TAP_PORT` = backend `TAP_API_URL`) |
| --- | --- | --- | --- | --- |
| Lead / main checkout | 9000 | 8790 | 9229 | 9311 (CrediMax stand-in 9313) |
| Payments | 9100 | | | |
| Address | 9200 | | | |
| MCP | 9300 | 8793 | 9230 | |
| Onboarding session | 9177 | | | |
| Workstreams | 9400-9499 (one block of ten each, e.g. 9400-9409) | 8794-8799 | 9430-9439 | inside the workstream block (e.g. 9411, CrediMax 9413) |

Check a port is free before starting (`lsof -nP -iTCP:<port> -sTCP:LISTEN`) and stop your servers when done.
`gateways-acceptance.mjs` refuses to start when its stand-in port is taken instead of answering another backend's
payments. Gateway example for a workstream:

```
npx wrangler dev --port 8794 --inspector-port 9431 --local-upstream localhost:8794 \
  --var FOULAD_API_URL:http://localhost:9400 --var PUBLIC_URL:http://localhost:8794 --persist-to <scratch dir>
MCP_URL=http://localhost:8794/mcp SEDRA_API_URL=http://localhost:9400 SECRETS=... DEV_AUTH_SECRET=... node --test test/*.test.mjs
```

## Known limits

- `onboarding-prod-acceptance.mjs` cannot read the database (it is production-safe), so its fictional phone numbers are
  random; a collision with an older run's verified number is possible but rare.
- `onboarding-qa-production.mjs` consumes single-use production invitations and is not part of local repeated runs.
- Backends that share one database and one Redis still share background jobs and rate-limit buckets; give each
  concurrent backend its own database and Redis index (section 1).
