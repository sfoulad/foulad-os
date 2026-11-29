# Connecting AI assistants: OAuth 2.1 login and consent

Status: implemented and tested locally (`tools/e2e/mcp-oauth-acceptance.mjs`). Not deployed yet. All Core API
changes are additive.

## Endpoint

The canonical MCP URL is **`https://mcp.sedra.one`** (Streamable HTTP at `/`: POST JSON-RPC, GET with
`Accept: text/event-stream`, DELETE to end a session; no redirects). A browser that opens it still sees the landing
page.

`https://mcp.sedra.one/mcp` **remains supported** for existing connections, grants, tokens and registered clients.
Nothing has to be reconnected.

They are two OAuth protected resources (RFC 8707, RFC 9728) served by one authorization server
(`issuer https://mcp.sedra.one`):

| Resource | Protected resource metadata | 401 `WWW-Authenticate` `resource_metadata` |
| --- | --- | --- |
| `https://mcp.sedra.one` | `/.well-known/oauth-protected-resource` | `https://mcp.sedra.one/.well-known/oauth-protected-resource` |
| `https://mcp.sedra.one/mcp` | `/.well-known/oauth-protected-resource/mcp` | `https://mcp.sedra.one/.well-known/oauth-protected-resource/mcp` |

The audience check is strict: a token issued for one resource is refused at the other, and a refresh cannot switch
resources (`invalid_target`). An authorization request without `resource`, and any grant stored before resource
binding, belongs to `…/mcp`, where those clients started. A Sedra API credential sent directly as a Bearer token
(developers) is not an OAuth token: Sedra checks it on every call, and it works at either endpoint.

## The flow

1. In Claude, ChatGPT or another MCP client, the person adds `https://mcp.sedra.one`.
2. The client discovers the authorization server (`/.well-known/oauth-protected-resource` and
   `/.well-known/oauth-authorization-server`), identifies itself with a Client ID Metadata Document or registers
   dynamically (`/register`), and opens `/authorize` with PKCE S256 and `resource=https://mcp.sedra.one`.
3. **Sign in with the Sedra account**: email code, Google or Apple (when the web clients are configured), or a mobile
   number (only when Sedra enables merchant phone sign-in). This uses the existing Sedra identity (Core `/sedra/app/auth/*`).
   There is no separate identity system and no paid service.
   - A person already signed in on the gateway skips this step. The gateway keeps only an opaque session id in an
     HttpOnly, Secure, SameSite=Lax `__Host-` cookie. The Sedra refresh token stays server-side in KV (AES-GCM sealed
     with `SESSION_ENCRYPTION_KEY`) and rotates on use; refresh is single-flight per session.
   - Lifetime: 7 days idle, 30 days absolute. A cached Sedra access token is reused for at most 5 minutes.
   - Before showing consent and again before approving, the gateway checks the session with Core
     (`/sedra/app/me`). Signing out in the Sedra app, "sign out everywhere", a phone change, account deletion or a
     different signed-in person ends the gateway session at once.
   - "Not you?" is a POST with the page's CSRF token. It ends the gateway session and revokes the Sedra session
     (`POST /sedra/app/auth/logout`).
   - Every form post carries the authorization's CSRF token and must be same-origin. The exceptions are Apple's
     form_post (checked with the nonce) and Google's sign-in post (checked with `g_csrf_token`, the state cookie and
     the ID token nonce). Email sign-in codes are rate-limited per IP and per authorization.
4. **Consent** shows:
   - who is asking. The first line is something that can be checked; a self-declared name is never the heading:
     - **Verified domain: claude.ai — Client ID Metadata Document**, only for a CIMD client whose `client_id` URL is on
       an allowlisted host (`claude.ai`, `claude.com`, `anthropic.com`, `chatgpt.com`, `openai.com`, exact host).
     - **Unverified app published at <host>**: a CIMD client on any other host.
     - **Unverified app: name provided by the app itself**: a dynamically registered client, whatever its redirect host.
     - The name the app gave (control and bidi characters removed), and "Returns to: <redirect host>" as information.
       Loopback redirects get a warning. Client logos and links are never shown.
   - the businesses the person may connect (owners only; others are shown with the reason)
   - access level: read only, or assistant
   - permissions, which can be unticked
   - what always stays human
   - expiry: 30, 90 or 180 days, or 1 year
   - an option, **unticked by default**, to disconnect the person's own earlier connection of the same app (same
     `client_id` and return host; never matched by name, never someone else's connection)
5. **Allow**: the authorization is claimed atomically first (a double submit creates one connection). Core creates the
   AI connection (an ordinary scoped `ai_assistant` API client, owner only, audited, owners notified). Its credential
   goes straight into the gateway's encrypted OAuth grant. The assistant gets an OAuth access token bound to the
   resource it asked for, never the Sedra credential. If the OAuth grant cannot be completed after Core approved, the
   gateway disconnects the new connection again. The redirect goes only to the registered redirect URI, with `code`,
   `state` and `iss`. **Deny**: the redirect carries `error=access_denied` and `state`.
6. The connection appears in the Sedra app, where permissions can be changed and it can be disconnected at any time.
   Permission changes apply on the assistant's next call (Core checks every call; the tool list refreshes within a
   minute).

The **one-time connect code** from the Sedra app stays as an alternative, under "Have a connect code from the Sedra
app?". Developers can still use a Sedra API credential.

### When the authorizing person loses access

Connecting an assistant is an owner's decision. When the person who authorized a connection is removed from the
business (`team.members.remove`, platform admin membership changes), stops being an owner (`team.members.set_role`, an
invitation that changes their role), or deletes their account, the AI connections they authorized for that business
stop at once: revoked, or, for a connection that also serves another business, removed from this business only.
Audited as `ai.connections.revoke_on_access_change`; the remaining owners are notified. Developer (`integration`)
credentials are not changed.

Unchanged: PKCE, tenant isolation, merchant phone requirements (staff phone enforcement applies to consent), business
verification and the commercial lock (they apply to every call), and human-approval policies (money, publishing, bulk
prices, deletions and cancellations become approvals). `payments:sensitive` can never be granted to an assistant.

## Core contracts

| Endpoint | Who | Purpose |
| --- | --- | --- |
| `GET /sedra/app/auth/providers` | public | Additive: `email.available`; `phone { available, production, web }` (the public Firebase web config appears only when merchant phone sign-in is enabled) |
| `GET /sedra/app/ai/permissions` | public | Access levels, every permission (en/ar) and what stays human-only |
| `GET /sedra/app/ai/authorization-options?client_name&client_id&redirect_uri` | signed-in person | `client { name, identity (verified_domain \| unverified), verified_domain, verified_platform, metadata_host, redirect_host, client_id }`; `businesses[] { tenant_id, name, role, can_authorize, reason (owner_only, business_suspended, phone_verification_required), existing_connections[] }` (same `client_id` and redirect host only); `access_levels[]`; `human_only[]`; `expiry_days` |
| `POST /sedra/app/ai/authorizations` | owner, people only | `{ tenant, access: read_only \| assistant, scopes?, intersect_scopes?, expires_in_days?, client { name, client_id, redirect_uri }, replace_connection_id? }` returns the credential **once** plus `connection`. Reasons: `scope_not_allowed`, `no_scopes`, `business_suspended`, `tenant_forbidden`. |
| `GET /sedra/app/businesses/{t}/ai/connections` | owner | Additive: `method` (`oauth_login`, `connect_code`, `api_key`), `platform` (only for a verified CIMD client; older records show `null`), `identity`, `verified_domain`, `redirect_host`, `authorized_by` |
| `POST /sedra/app/businesses/{t}/ai/connections/{id}` | owner | `{ access?, scopes?, name? }` changes the access level or permissions. It takes effect on the assistant's next call. |
| `POST /sedra/app/businesses/{t}/ai/connections/{id}/revoke` | owner | Disconnect. The credential stops working immediately; the assistant's next call fails. |
| `POST /sedra/app/businesses/{t}/ai/connections` | owner | Create a connect code (alternative method) |
| `team.members.remove`, `team.members.set_role` | owner | Additive result field `ai_connections_disconnected` |

Notifications: `type: "ai_connection"` with `tenant_id`, `deep_link: "sedra://business/{tenant}/ai"` and
`route: "business.ai"` (connected; and disconnected because the authorizing person lost access).

MCP coverage: connection management is human-only (`EX.credentials`), and the consent itself happens outside MCP.

### Client IP for rate limits

Core takes the caller's IP from one helper, `clientIp(req)` (`lib/foulad/client-ip.ts`), used by every limiter. It
never trusts `cf-connecting-ip` or the left-most `x-forwarded-for` (api.sedra.one is a direct Railway CNAME, so a
caller could choose them). Order: the gateway's forwarded IP (`x-sedra-client-ip`, `-ts`, `-sig`: HMAC-SHA256 with
`MCP_GATEWAY_SHARED_SECRET` over `<ip>.<unix seconds>`, at most 60 s old); then Railway's `x-real-ip`
(`SEDRA_TRUSTED_IP_HEADER` changes the header, `none` disables it); then the right-most `x-forwarded-for` entry; then
the socket address. Until the secret is set, sign-ins through the gateway share the gateway's address budget (safe,
but stricter). Railway documents `X-Real-IP` as the client's address but not whether it overwrites a client-sent
value: confirm once in production by sending a forged `X-Real-IP` and checking the logged address.

## Gateway configuration

`wrangler.jsonc` vars (optional, public identifiers):
- `GOOGLE_WEB_CLIENT_ID`: a Google OAuth **web** client. Authorized JavaScript origin: `https://mcp.sedra.one`.
  Authorized redirect URI: exactly `https://mcp.sedra.one/authorize/google` (the sign-in page posts there, with no
  query string; the authorization travels in a 10-minute `__Host-sedra_gstate` cookie, SameSite=None; Secure). The
  same client id must be in Core `GOOGLE_AUDIENCES`.
- `APPLE_SERVICES_ID`: a Sign in with Apple Services ID with domain `mcp.sedra.one` and return URL `https://mcp.sedra.one/authorize/apple`. The id must be in Core `APPLE_AUDIENCES`.

Secrets (`wrangler secret put`), to be set by the owner:
- `MCP_GATEWAY_SHARED_SECRET` (32+ characters): the same value as Core's `MCP_GATEWAY_SHARED_SECRET` (Railway).
- `SESSION_ENCRYPTION_KEY` (32+ characters): seals the Sedra session tokens kept in KV. Without it they are stored
  as before (unencrypted JSON in KV). Changing it signs everyone out of the gateway (not out of their assistants).

Bindings added: `AUTH_RATE_LIMITER` (10 per minute per key) and the `AuthzClaim` Durable Object (migration `v2`).

Without the Google and Apple ids, those buttons are hidden and email codes still work, provided production email
delivery is configured (`RESEND_API_KEY` and `SEDRA_EMAIL_FROM` in Core).

Phone sign-in appears automatically when Core enables merchant phone verification (`SEDRA_PHONE_VERIFICATION=1`, with
`FIREBASE_WEB_API_KEY` and `mcp.sedra.one` added to Firebase authorized domains). It is off in production.

## Local testing note

`wrangler dev` presents requests as the production custom domain unless started with `--local-upstream`. Run it like
this (both endpoints are then `http://localhost:8790` and `http://localhost:8790/mcp`):

```
npx wrangler dev --port 8790 --local-upstream localhost:8790 --var FOULAD_API_URL:http://localhost:9000 --var PUBLIC_URL:http://localhost:8790
GATEWAY=http://localhost:8790 DEV_AUTH_SECRET=... node tools/e2e/mcp-oauth-acceptance.mjs
MCP_URL=http://localhost:8790/ node --test test/mcp-e2e.test.mjs test/oauth-flow.test.mjs   # and again with /mcp
```

With this branch's Core, also set `CORE_ACCESS_REVOCATION=1` for the acceptance check on removing an owner.
