# Connecting AI assistants: OAuth 2.1 login and consent

Status: implemented and tested locally on 2026-11-29 (`tools/e2e/mcp-oauth-acceptance.mjs`, 11/11 passing). Not
deployed yet. All API changes are additive.

## The flow

1. In Claude, ChatGPT or another MCP client, the person adds `https://mcp.sedra.one/mcp`.
2. The client discovers the authorization server (`/.well-known/oauth-protected-resource/mcp` and
   `/.well-known/oauth-authorization-server`), registers dynamically (`/register`) and opens `/authorize` with PKCE S256.
3. **Sign in with the Sedra account**: email code, Google or Apple (when the web clients are configured), or a mobile
   number (only when Sedra enables merchant phone sign-in). This uses the existing Sedra identity (Core `/sedra/app/auth/*`).
   There is no separate identity system and no paid service.
   - A person already signed in on the gateway skips this step. The gateway keeps only an opaque session id in an
     HttpOnly, Secure, SameSite=Lax cookie. The Sedra refresh token stays server-side in KV and rotates on every use.
     The session lasts 30 days, and "Not you?" signs out.
4. **Consent** shows:
   - the requesting assistant, and its return host (the platform is identified from the redirect host, never from the self-declared name)
   - the businesses the person may connect (owners only; others are shown with the reason)
   - access level: read only, or assistant
   - permissions, which can be unticked
   - what always stays human
   - expiry: 30, 90 or 180 days, or 1 year
   - an option to replace an earlier connection of the same assistant
5. **Allow**: Core creates the AI connection (an ordinary scoped `ai_assistant` API client, owner only, audited, owners
   notified). Its credential goes straight into the gateway's encrypted OAuth grant. The assistant gets an OAuth
   access token bound to `…/mcp` (RFC 8707), never the Sedra credential. The redirect goes only to the registered redirect URI, with `code` and `state`.
   **Deny**: the redirect carries `error=access_denied` and `state`.
6. The connection appears in the Sedra app, where permissions can be changed and it can be disconnected at any time.

The **one-time connect code** from the Sedra app stays as an alternative, under "Have a connect code from the Sedra
app?". Developers can still use a Sedra API credential.

Unchanged: dynamic client registration, PKCE, tenant isolation, merchant phone requirements (staff phone
enforcement applies to consent), business verification and the commercial lock (they apply to every call), and
human-approval policies (money, publishing, bulk prices, deletions and cancellations become approvals).
`payments:sensitive` can never be granted to an assistant.

## Core contracts

| Endpoint | Who | Purpose |
| --- | --- | --- |
| `GET /sedra/app/auth/providers` | public | Additive: `email.available`; `phone { available, production, web }` (the public Firebase web config appears only when merchant phone sign-in is enabled) |
| `GET /sedra/app/ai/permissions` | public | Access levels, every permission (en/ar) and what stays human-only |
| `GET /sedra/app/ai/authorization-options?client_name&client_id&redirect_uri` | signed-in person | `client { name, verified_platform, redirect_host }`; `businesses[] { tenant_id, name, role, can_authorize, reason (owner_only, business_suspended, phone_verification_required), existing_connections[] }`; `access_levels[]`; `human_only[]`; `expiry_days` |
| `POST /sedra/app/ai/authorizations` | owner, people only | `{ tenant, access: read_only \| assistant, scopes?, intersect_scopes?, expires_in_days?, client { name, client_id, redirect_uri }, replace_connection_id? }` returns the credential **once** plus `connection`. Reasons: `scope_not_allowed`, `no_scopes`, `business_suspended`, `tenant_forbidden`. |
| `GET /sedra/app/businesses/{t}/ai/connections` | owner | Existing. Additive: `method` (`oauth_login`, `connect_code`, `api_key`), `platform`, `redirect_host`, `authorized_by` |
| `POST /sedra/app/businesses/{t}/ai/connections/{id}` | owner | New: `{ access?, scopes?, name? }` changes the access level or permissions. It takes effect on the assistant's next call. |
| `POST /sedra/app/businesses/{t}/ai/connections/{id}/revoke` | owner | Existing: disconnect. The credential stops working immediately; the assistant's next call fails. |
| `POST /sedra/app/businesses/{t}/ai/connections` | owner | Existing: create a connect code (alternative method) |

Notification when an assistant is connected: `type: "ai_connection"`, with data `tenant_id`, `connection_id`,
`deep_link: "sedra://business/{tenant}/ai"` and `route: "business.ai"`.

MCP coverage: connection management is human-only (`EX.credentials`), and the consent itself happens outside MCP.

## Gateway configuration

`wrangler.jsonc` vars (optional, public identifiers). Full owner instructions: [auth-configuration.md](auth-configuration.md).
- `GOOGLE_WEB_CLIENT_ID`: a Google OAuth **web** client. Authorized JavaScript origin `https://mcp.sedra.one`,
  authorized redirect URI `https://mcp.sedra.one/authorize/google`. The same client id must be in Core `GOOGLE_AUDIENCES`.
  Open issue: the page currently sends `login_uri` with a per-request `?s=` query, which Google requires to match a
  registered redirect URI exactly; the gateway must post to the fixed URI (see auth-configuration.md, 2.0).
- `APPLE_SERVICES_ID`: a Sign in with Apple Services ID (planned `com.sedra.web`, primary App ID `com.sedra.app`) with
  domain `mcp.sedra.one` and return URL `https://mcp.sedra.one/authorize/apple`. The id must be in Core
  `APPLE_AUDIENCES`. No key or client secret is needed: only the `id_token` is verified; the `code` is never redeemed.

Add each id to Core before setting the gateway variable. Without them, those buttons are hidden and email codes
still work, provided production email delivery is configured (`RESEND_API_KEY` and `SEDRA_EMAIL_FROM` in Core today;
Cloudflare Email Sending is the recommended replacement, see auth-configuration.md).

Phone sign-in appears automatically when Core enables merchant phone verification (`SEDRA_PHONE_VERIFICATION=1`, with
`FIREBASE_WEB_API_KEY` and `mcp.sedra.one` added to Firebase authorized domains). It is off in production.

## Local testing note

`wrangler dev` presents requests as the production custom domain unless started with
`--local-upstream localhost:8790`. Without that flag, tokens bound to the local `/mcp` URL fail the audience check.
Run it like this:

```
npx wrangler dev --port 8790 --local-upstream localhost:8790 --var FOULAD_API_URL:http://localhost:9000 --var PUBLIC_URL:http://localhost:8790
GATEWAY=http://localhost:8790 DEV_AUTH_SECRET=... node tools/e2e/mcp-oauth-acceptance.mjs
```
