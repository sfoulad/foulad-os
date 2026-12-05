# Sedra engineering security standards

Permanent rules. A change that touches one of these areas follows the standard, or changes the standard in the same
pull request, with the reason.

## MCP gateway token validation and abuse controls

Applies to `foulad/apps/mcp-gateway` (Worker `foulad-os-mcp`, https://mcp.sedra.one). Code:
`src/token-format.ts`, `src/grant-id.ts`, `src/bearer-check.ts`, `src/consistent-kv.ts`, `src/claim.ts`,
`src/monitor.ts`. Tests: `test/token-gate.test.mjs`, `test/consistent-kv.test.mjs`. Protocol and flows:
[mcp-authorization.md](mcp-authorization.md).

### Rules

1. **Nothing is looked up for a token that cannot be ours.** Before any Durable Object (DO), KV or rate-limiter call,
   an OAuth access token, refresh token or authorization code must have the exact shape the gateway issues:
   `<userId>:<16-character grant id>:<32-character secret>`, where `userId` is `apic_<ULID>` (a Sedra connection id),
   optionally followed by `.<22-character tag>`. Anything else is refused (bearer: 401; token endpoint: `invalid_grant`,
   or `200` for an RFC 7009 revocation).
2. **The connection must be authentic before any lookup.**
   - Grants issued from this standard on carry a signed userId: `<connection id>.<tag>`, the tag being the first 22
     base64url characters of HMAC-SHA256(`SESSION_ENCRYPTION_KEY`, `sedra-oauth-user:<connection id>`). A tag that does
     not verify is refused. Connection ids cannot be rotated without the key, so rotating ids costs nothing.
   - Grants issued before carry the bare connection id ("legacy", for example the owner's Claude connection from #88).
     A bare id is accepted only if it is in the legacy registry: one DO (`legacy-grants`) that lists the grants with
     bare ids from KV (a paginated KV list, rebuilt at most every `LEGACY_REGISTRY_REBUILD_MINUTES`). Each isolate
     keeps a copy for `LEGACY_REGISTRY_REFRESH_MINUTES`. No new legacy grants are created, so the list only shrinks,
     except during a rollback to an older version (see Rollback).
   - An unlisted bare id: bearer 401; at the token endpoint `503 temporarily_unavailable` (so a real client from a
     rollback window keeps its refresh token and succeeds after the next rebuild).
3. **Known connections are limited per connection, never per address.** Assistant platforms (Claude, ChatGPT) send many
   people's requests from shared egress addresses, so a per-IP limit would throttle all of them together.
4. **Unknown connections are bounded per address and per location.** Only when the legacy registry cannot be read at
   all is a bare id "unknown"; it is then looked up only within a per-IP cap and a global (per Cloudflare location)
   cap. Known connections (a verified tag, or listed in the registry copy) are checked before and never touch these
   caps, so a distributed attack that saturates them cannot stop existing connections.
5. **Grants and tokens are strongly consistent.** The OAuth library's `grant:` and `token:` records are kept in one DO
   per connection (`kv:<userId>`), written first and read first, with tombstones for deletions; KV serves only
   records the DO has never seen. A refresh works right after the code exchange, and a revocation applies to the very
   next request. If the DO cannot be reached, validation fails (never a possibly stale KV copy).
6. **A connection disconnected in the Sedra app is refused at once.** Tool calls are checked by Core on every call; MCP
   `initialize` and `tools/list` re-check the credential with Core (401 `invalid_token`).
7. **No orphaned credential.** When the library deletes a grant (revocation, replayed code, refused refresh), the
   connection's DO releases the connection in Core (signed `POST /sedra/agent/connect/release`; up to 3 attempts, 10
   minutes apart; a 404 is final).
8. **Never log a credential.** No token, code, refresh token, Sedra credential, secret or full IP address appears in
   any log line. Addresses are logged as a 12-hex keyed hash. `test/token-gate.test.mjs` scans emitted lines.

### Thresholds and why

| Control | Mechanism | Value | Reasoning | Change |
| --- | --- | --- | --- | --- |
| MCP requests per connection | `RATE_LIMITER` (namespace 4101, existing), key `bearer:<connection>` | 120 / 60 s | The same budget as tool calls per actor (key `<actorId>` in the same binding). An interactive Claude or ChatGPT conversation makes a request every few seconds at most; 20 a minute is busy. 120 leaves 6x headroom. | Binding limit: deploy |
| Token endpoint per connection (code exchange, refresh, RFC 7009 revocation) | `AUTH_RATE_LIMITER` (namespace 4102, existing), key `token:<connection>` | 10 / 60 s | A connection exchanges one code, refreshes about once an hour (access tokens last 3,600 s), and revokes at most a couple of tokens when disconnecting. 10 a minute allows retries after temporary errors. | Binding limit: deploy |
| Lookups that find nothing, per connection | `AUTH_RATE_LIMITER`, key `miss:<connection>`, consumed per miss | 10 / 60 s | Someone who knows a connection id (for example a legacy bare id) can make up grant ids under it. A real client presents its own grant and does not miss (an expired access token misses once, then it refreshes). Over the budget, the isolate refuses that connection's grants it has not seen found for 60 s before any lookup; grants it has seen found (the real client's) are not affected and the flood no longer consumes the connection's 120 a minute. Isolate memory holds the "over budget" state because a rate limiter cannot be read without consuming it. | Binding limit: deploy |
| Unknown bare ids per address (registry unreadable only) | `AUTH_RATE_LIMITER`, key `unknown:ip:<ip hash>` | 10 / 60 s | Only reached when the registry DO is down; real clients have known ids. | Binding limit: deploy |
| Unknown bare ids, all addresses, per Cloudflare location | `AUTH_RATE_LIMITER`, key `unknown:global` | 10 / 60 s per location | Bounds lookups at 14,400 a day per location during an outage of the registry. Workers rate limits are per location and approximate. | Binding limit: deploy |
| Legacy registry rebuild | DO `legacy-grants` | 15 min | Picks up grants created by an older version during a rollback window. | Var `LEGACY_REGISTRY_REBUILD_MINUTES` |
| Legacy registry copy per isolate | isolate memory | 5 min | One DO request per isolate per 5 minutes, only while legacy tokens are seen. | Var `LEGACY_REGISTRY_REFRESH_MINUTES` |
| Daily DO allowance for alerts | usage DO `usage:<UTC day>` | 100,000 | The Workers Free plan's DO requests per day. | Var `USAGE_DAILY_DO_ALLOWANCE` |
| Daily KV read allowance for alerts | usage DO | 100,000 | Free plan KV reads per day. | Var `USAGE_DAILY_KV_READ_ALLOWANCE` |
| Daily KV write allowance for alerts | usage DO | 1,000 | Free plan KV writes per day (deletes have their own 1,000 and are counted here too, conservatively). The first free limit reached at normal traffic. | Var `USAGE_DAILY_KV_WRITE_ALLOWANCE` |
| Alert levels | usage DO | 50 %, 80 % | | Var `USAGE_ALERT_PERCENTS` |
| Sampling of successful checks | log | 1 % | | Var `LOG_SAMPLE_RATE` |

Why there is no 600-a-minute per-IP limit any more: a per-IP limit large enough for a shared assistant address
(hundreds of users) would let one attacker address make about 860,000 lookups a day. With authentic connection ids
(rules 1 and 2) a made-up token makes no lookup at all, so no per-IP limit on known connections is needed, and none
is applied (rule 3).

Reuse: no new rate-limit binding or namespace. The existing `RATE_LIMITER` (4101) and `AUTH_RATE_LIMITER` (4102)
serve these keys, with different key prefixes (separate counters). Namespace ids are account-wide; 4101 and 4102 are
used only by this Worker (checked across every `wrangler.jsonc` in sfoulad/sedra, all branches, and
sfoulad/sedra-developers-by-foulad on 2026-11-30). The legacy registry, the usage counter and the per-connection store
reuse the existing `AuthzClaim` DO class (no new class, no migration). Isolate memory caches only the legacy registry
copy, the grants seen found recently, and the connections over their miss budget (60 s); no Cache API is used.

### Monitoring

Workers Logs, JSON lines:

- `mcp_token_check` with `kind`: `ok` (sampled), `malformed`, `forged`, `unknown_legacy`, `miss` (a well-formed,
  authentic token that does not exist, for example an expired access token), `throttled_miss`, `throttled_connection`,
  `throttled_token_endpoint`, `throttled_unknown_ip`, `throttled_unknown_global`. Fields: `count` (occurrences in
  this isolate since the previous line of that kind; a kind is logged at most every 10 s), `ref` (random), `path`,
  `ip` (12-hex keyed hash), and `connection` only for authentic connections.
- `mcp_usage_alert` with `day`, `metric` (`do`, `kv_read`, `kv_write`), `percent`, `count`, `misses`, `allowance`;
  `mcp_usage_alert_not_delivered` if Core could not be told.
- `mcp_grant_revoked_released`, `mcp_grant_release_not_found`, `mcp_grant_release_failed` (`ref`, `connection_id`).

Suggested Workers Logs queries: `kind = "forged"` or `"malformed"` counts by hour (probing), `throttled_*` (abuse or a
limit that is too low), `miss` per connection (a client using expired tokens, or a token holder probing).

### Alerts

Each isolate counts what it causes: DO requests (the connection store calls, and 2 per authenticated MCP request for
the session object), KV reads and KV writes (every OAUTH_KV call through the gateway, the OAuth library's included).
It adds them to the day's usage DO about once a minute (one extra DO request per isolate-minute). When a metric's
total crosses each of `USAGE_ALERT_PERCENTS` of its allowance (`USAGE_DAILY_DO_ALLOWANCE`,
`USAGE_DAILY_KV_READ_ALLOWANCE`, `USAGE_DAILY_KV_WRITE_ALLOWANCE`), the usage DO logs `mcp_usage_alert` and sends a
signed notice to Core (`POST /sedra/agent/gateway/usage-alert`, HMAC with `MCP_GATEWAY_SHARED_SECRET` over
`usage-alert:<day>:<metric>:<percent>:<count>:<misses>:<allowance>.<ts>`). Core notifies the platform administrators
once per day, metric and level (`alertOnce`). The counts are estimates (lower bounds; the registry rebuild's KV list
is not counted; the Cloudflare dashboard is authoritative).

Owner checklist (Cloudflare dashboard, not code):
- Cloudflare dashboard > Notifications: add the usage notifications offered for Workers and Durable Objects on the
  account (names differ by plan), and keep Workers Logs enabled (`observability` in `wrangler.jsonc`) for the queries
  above.
- Optional, on the Free plan: one WAF rate limiting rule (Free plan: 1 rule, IP only, 10 s period) on path `/mcp` and
  `/token`, to cap a single address before it reaches the Worker at all (Worker requests count toward the 100,000 a
  day even when the gateway refuses a token without any lookup). Size it above a shared assistant address's normal
  rate.

### Cost (Workers Free plan)

Free allowances, per day, reset at 00:00 UTC:
- Workers requests: 100,000; over it, Error 1027 (fail closed or fail open per route).
  https://developers.cloudflare.com/workers/platform/limits/
- Durable Objects: 100,000 requests (HTTP or RPC, alarms included), 13,000 GB-s, 5 million SQLite rows read, 100,000
  rows written; over any of them, "further operations of that type will fail with an error". Nothing is billed on the
  Free plan. https://developers.cloudflare.com/durable-objects/platform/pricing/
- KV: 100,000 reads, 1,000 writes, 1,000 deletes, 1,000 lists; over it, operations of that type fail.
  https://developers.cloudflare.com/kv/platform/pricing/
- Rate limiting binding: no price is listed; limits are per location and approximate.
  https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/

Per normal MCP request (authentic token): 1 Worker request; about 3 DO requests (the token lookup in the connection
store, and the MCP session object's binding check and the request itself); no KV read (legacy tokens: one KV read until
their next refresh copies them into the store); `initialize` and `tools/list` add one call to Core. Per refresh: 1
Worker request, about 3 DO requests, and 2 KV writes (the library writes the grant and the new token to KV as well).

At expected traffic (for example 20 active connections, 300 MCP requests each a day, an hourly refresh):
6,000 Worker requests, about 20,000 DO requests, about 1,000 KV writes a day. KV writes are the first free limit
reached: the OAuth library writes 2 keys per refresh, so about 20 connections refreshing every hour use the 1,000
writes a day. Beyond that, the Workers Paid plan is needed (or the KV copy of grant and token records can be turned
off once rollback to versions without the connection store is no longer required).

Worst case under sustained abuse, after these controls:
- Made-up tokens (any shape, rotated ids, any number of addresses): no DO, KV or rate-limiter call; each still counts
  as a Worker request (100,000 a day). Only a WAF rule in front of the Worker caps that.
- Someone who knows a connection id but holds no token (made-up grants under it): about 10 lookups a minute per
  location for that connection (the miss budget), then none; the real client is not throttled.
- A holder of one real connection: at most 120 MCP requests a minute, about 360 DO requests a minute, about 520,000 a
  day: enough to exhaust the free DO allowance in about 5 hours. The 50 % and 80 % alerts name it in the logs; revoke
  the connection in the Sedra app. The token endpoint is bounded at 10 a minute per connection (about 14,400 a day).
- Registry DO unreachable: unknown bare ids, at most 10 a minute per location in total.

If a free DO allowance is exhausted, DO operations fail until 00:00 UTC: the connection store fails, so OAuth tokens are
refused (fail closed), and MCP sessions themselves are Durable Objects, so the whole MCP service is unavailable, for
Sedra API credentials too. Nothing is billed on the Free plan.

### Rollback

- Roll back with `wrangler rollback <version-id>` (or the Cloudflare dashboard: Workers & Pages > foulad-os-mcp >
  Deployments > Rollback). The version live before a deploy is recorded in that deploy run's summary ("foulad-os-mcp
  before"); for the release before this standard it is the version deployed by run 46488257654 (commit 34c4aa8fa7).
  https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/ (the last 100
  versions, at most 30 days; blocked only by a DO class change, and this standard adds none).
- Tokens issued after the deploy keep working on the older version: every grant and token record is also written to
  KV, revocations delete the KV copy too, and the older version reads KV. Signed user ids (`<connection>.<tag>`) are
  opaque to it. The DO copies stay unused and are removed by the objects' alarms.
- What the older version brings back: the KV read cache (a refresh right after an exchange can fail, revocations can
  take up to a minute), no release of orphaned connections (its guard does not recognise signed ids), and no
  `initialize` re-check.
- Deploying this version again after a rollback: grants created by the older version have bare ids; they are picked up
  by the next legacy registry rebuild (`LEGACY_REGISTRY_REBUILD_MINUTES`, plus the isolate copy refresh). Until then
  their bearer tokens get 401 and their refreshes `503 temporarily_unavailable` (the client keeps its refresh token).
- `SESSION_ENCRYPTION_KEY` signs grant user ids: rotating it makes every signed grant unusable (each assistant must
  reconnect), in addition to ending gateway sessions.

## Tenant authorization (business isolation)

Mandatory for every existing and future Core capability, route, job, subscriber, cache and notification (owner P0,
2026-12-05). Enforcement is in Core only; clients (Sedra Apple, storefront, MCP gateway) never filter for security.

Code: `src/lib/foulad/pipeline.ts` (`invoke`, `resolveTenant`), `authz.ts` (`tenantFor`, `withRequestContext`),
`notification-scope.ts`, `push.ts` (`notifyUsers`, `recipientsFor`), `qa-visibility.ts` (`approvalScope`),
`participation.ts` (`assertParticipationIn`, `assertListingIn`). Tests: `__tests__/tenant-route-guard.unit.spec.ts`,
`integration-tests/http/tenant-isolation-p0.spec.ts`.

### Rules

1. **Business context comes from Core, and fails closed.** A business-scoped request resolves its business through
   `tenantFor`, `resolveTenant` with a permission check, or the capability pipeline (`invoke`, `runCap`,
   `invokeForApp`), which check the caller's identity, current membership, role, permission and scope. A missing,
   unknown or ambiguous business is refused. The business id is never taken from a request body.
2. **Memberships are read on every request.** Revoking a membership takes effect on the next request and the next
   delivery; nothing caches an authorization decision across requests.
3. **Objects belong to the business in the URL.** A route that takes an object id under `/businesses/:tenant` loads the
   object filtered by that business (or calls an `assert…In` helper) and answers 404 otherwise, before any change or
   audit row.
4. **Notifications are authorized at delivery.** `notifyUsers` keeps only recipients allowed for the notification's
   business and type (`authorizedRecipients`): members of the business for business types, platform administrators
   for platform types (`verification_review`, `application`, `platform_alert`, `qa_monitoring`), the person
   themselves for personal types (`account_security`). If the check fails, nothing is sent. `recipientsFor` returns
   the business's owners and managers only.
5. **Notifications are authorized at read.** The inbox list, unread counts, summary, mark-read and archive apply
   `inboxVisibilitySql`/`inboxVisibilityFilter`: rows with no business, personal rows, rows of businesses the caller
   is a member of now, and platform types for a platform administrator outside Merchant View. Rows delivered earlier
   to someone who is no longer authorized stay invisible and cannot be changed.
6. **Platform administration is not merchant membership.** A platform administrator's merchant workspace (inbox,
   approvals feed, `/me` `pending_approvals`, Living Office, reports) shows only businesses they are a member of.
   Platform-wide lists live under `/sedra/app/admin/*` and `/admin/foulad/*`, which require `superAdmin` and are
   audited. `X-Sedra-Context: merchant` drops platform privileges entirely.
7. **Background work carries its business.** Jobs, queues and subscribers pass the business id and recipients through
   rules 1 and 4; caches and storage keys include the business id; AI contexts are built from tenant-scoped
   capabilities only.
8. **Shoppers see only their own history.** A central customer identity returns orders of the signed-in shopper only;
   per-business order history is limited to that business's sales channel.
9. **Every new route is covered.** `tenant-route-guard.unit.spec.ts` fails for a `/businesses/:tenant` route without a
   central guard, a marketplace object route without an ownership check, or an inbox route without the visibility
   rule. A business-scoped feature adds an isolation case to the integration spec (two businesses; one- and
   two-membership users; a platform administrator; a revoked member).
