# Identity and Foulad ID integration

## Today

| Identity | Mechanism |
| --- | --- |
| Platform / merchant staff | Medusa `user` + `emailpass` auth provider; Foulad roles via `foulad_platform_admin` and `foulad_tenant_member` |
| Customers | Medusa `customer` + `emailpass` |
| AI assistants, integrations | `foulad_api_client` credentials (hashed), optionally wrapped by OAuth 2.1 at the MCP gateway |
| Devices | `foulad_device` credentials + timestamp + nonce |

## Foulad ID (OAuth 2.0 + OIDC + PKCE)

`apps/backend/src/modules/auth-foulad-id` is a Medusa auth provider (`foulad-id`)
implementing the authorization-code flow with PKCE (S256), `state` and `nonce`,
discovery via `/.well-known/openid-configuration`, and ID-token verification
against the issuer JWKS (RS256/ES256, issuer and audience checks). It is independent
code; Medusa's Enterprise OIDC module is not used.

Enable it by setting `FOULAD_ID_ISSUER`, `FOULAD_ID_CLIENT_ID`,
`FOULAD_ID_CLIENT_SECRET` (confidential clients) and `FOULAD_ID_CALLBACK_URL`.
Medusa then exposes `/auth/{user|customer}/foulad-id` and `/auth/{actor}/foulad-id/callback`.

### Integration contract (what Foulad ID needs to provide)

1. Two OIDC clients: `foulad-os-admin` (staff) and `foulad-os-storefront` (customers),
   with redirect URIs `<backend>/auth/user/foulad-id/callback` and each storefront's callback.
2. Claims: `sub` (stable), `email`, `email_verified`, `name`; optional
   `foulad_roles` / `foulad_tenants` for staff, mapped to `foulad_tenant_member`.
3. JWKS endpoint and discovery document.
4. Later: an MCP-gateway client so the authorization page signs the human in with
   Foulad ID instead of pasting a credential.

**Status:** implemented and unit-tested (PKCE), **not yet tested against the live
Foulad ID**. Foulad ID and Midad were not modified.
