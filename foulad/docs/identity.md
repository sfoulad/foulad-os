# Authentication and identity

Sedra authenticates each kind of caller with the mechanism that fits it. There is **no
dependency on a central identity service**. A Foulad-wide identity / single sign-on project
was postponed (2026-11-28); nothing in Sedra calls it, configures it or waits for it.

## What is implemented, per surface

| Surface | Who | Mechanism | Code |
| --- | --- | --- | --- |
| Sedra App API (`/sedra/app`, legacy `/foulad/app`) | Super admins, merchants, vendors, applicants | **Sign in with Apple** (identity token, JWKS, issuer, audience, SHA-256 nonce) or **Google Sign-In** (ID token, JWKS, issuer, audience; nonce optional for the iOS client, SHA-256 nonce required for web clients) → Sedra session: 30-minute HS256 access token + rotating opaque refresh token with reuse detection | `src/lib/foulad/identity.ts`, `app-auth.ts`, `src/api/foulad/app/auth/*` |
| App API, development only | Simulators, CI | Developer sign-in with `FOULAD_DEV_AUTH_SECRET` (404 when unset) | same |
| Merchant Agent API (`/sedra/agent`) | Integrations, AI assistants | Hashed API credentials `sdr_int_…` / `sdr_ai_…` (legacy `fos_`), scope + tenant role per call | `src/lib/foulad/actor.ts`, `keys.ts` |
| MCP server (`mcp.sedra.one`) | AI assistants | OAuth 2.1 (PKCE S256, dynamic client registration, RFC 9728 metadata); the consent page accepts an `sdr_ai_` credential once. Bearer `sdr_ai_` also accepted. | `apps/mcp-gateway` |
| Storefront API (`/store`) | Shoppers | Publishable key selects the business; customer email/password (`/auth/customer/emailpass`) → customer JWT | Commerce engine `emailpass` provider |
| Device API (`/sedra/devices`) | Vending machines | `sdr_dev_…` credential + `X-Device-Timestamp` (±5 min) + single-use `X-Device-Nonce` | `src/lib/foulad/devices.ts` |
| Platform console (`/admin`) | Platform operators | Staff email/password session; platform-admin and tenant-member records | `src/api/middlewares.ts` |

Accounts: one Sedra user per person. Identities from different providers are linked to the same
user **only by a provider-verified email**; otherwise a new user is created. Memberships, roles
and vendor seats belong to the user, not to the provider.

## Extension point for central identity / SSO later

App sign-in goes through a provider registry (`src/lib/foulad/identity.ts`):

```ts
registerIdentityProvider({
  id: "acme-sso", displayName: "Acme SSO", public: true,
  enabled: () => Boolean(process.env.ACME_SSO_ISSUER),
  verify: async (input) => ({ provider: "acme-sso", subject, email, emailVerified, privateRelay: false }),
})
// route: POST /sedra/app/auth/acme-sso → signInWith(req.scope, "acme-sso", body)
```

- `GET /sedra/app/auth/providers` lists enabled public providers, so clients render sign-in
  buttons from data and need no release when a provider is added.
- Sessions, refresh rotation, account linking, memberships and the capability pipeline are
  provider-independent, so a future OIDC/SSO provider plugs in without other changes.
- Staff and customer password sign-in use the commerce engine's auth-provider interface; an
  OIDC provider can be added there the same way (`authProviders` in `medusa-config.ts`).
- The MCP consent page can later offer SSO instead of pasting a credential (`authorize.ts`).

Removed on 2026-11-28: the unreleased `auth-foulad-id` provider and its `FOULAD_ID_*` variables
(never enabled in any deployment).
