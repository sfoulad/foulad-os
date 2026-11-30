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

Accounts: one Sedra user per person. A sign-in is identified by its provider and the provider's stable subject
(`sub`), never by its email: a known `(provider, sub)` always reaches its own user, whatever email it now carries.
Memberships, roles and vendor seats belong to the user, not to the provider.

### Automatic linking by email (new identities only)

A NEW identity joins an EXISTING account automatically only when the provider is **authoritative** for the email
(`VerifiedIdentity.emailAuthoritative`), meaning it proves the person controls that address now:

| Provider | Authoritative when |
| --- | --- |
| Google | `email_verified` is true and the email is `@gmail.com` / `@googlemail.com`, or the token has `hd` equal to the email's domain (Google Workspace). Google: "When `email` does not contain a `@gmail.com` suffix and `hd` is absent, Google is not authoritative ... ownership of the third party email account may have since changed" ([Verify the Google ID token](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)); always key on `sub` ([OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)). |
| Apple | `email_verified` (Apple verifies the Apple Account email, or issues the private relay address for our team; [Receiving a user's identity token](https://developer.apple.com/documentation/signinwithapple/receiving-a-users-identity-token)). Unchanged. |
| Email code, developer sign-in | Always (the code proves the address; developer sign-in is limited to test accounts). |

Otherwise:

- an existing account at that email: `409 conflict` with `details { reason: "link_required", cause:
  "email_not_authoritative", provider }` and an en/ar `user_message` ("A Sedra account already uses this email. Sign in
  with your usual method, then add Google from Account settings."). No account, identity or session is created.
- no account at that email: a new account, as before (legitimate users are never blocked).
- the person signs in with their usual method and adds the provider from inside the session:
  `POST /sedra/app/me/identities/{provider}/link` (recent sign-in or `reauth`; audited as `me.identities.link`;
  `409 identity_in_use` when it belongs to another user).

Unchanged: an unverified or missing email never links (a new account with a placeholder address); platform
administrators are never linked automatically (`link_required` without a `cause`); existing links keep working.
The same rule applies to the iOS app, the web and MCP (they share `POST /sedra/app/auth/google`) and to shopper
accounts (see customers.md).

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
