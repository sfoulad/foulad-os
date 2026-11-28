# Sedra App API: migration to the /sedra namespace (2026-11-28)

Audience: the Sedra Apple app (SedraKit) and any other first-party client.

## What changed

| Area | Before | Now |
| --- | --- | --- |
| App API base URL | `https://api.sedra.one/foulad/app` | `https://api.sedra.one/sedra/app` |
| Health | `GET /foulad/health` | `GET /sedra/health` |
| Agent API | `/foulad/agent/...` | `/sedra/agent/...` |
| Device API | `/foulad/devices/...` | `/sedra/devices/...` |
| OpenAPI (agent) | `/foulad/openapi` | `/sedra/openapi` |
| Store extensions | `/store/foulad/{tenant,categories,orders,customers/link}` | `/store/sedra/...` |
| Sandbox payment provider | `pp_foulad-sandbox_foulad-sandbox` | `pp_sedra_sandbox` |
| Sign-in methods | hard-coded Apple + Google buttons | `GET /sedra/app/auth/providers` (new) |

Request bodies, response bodies, status codes, error codes, tokens and sessions are
**identical** on both namespaces. Both paths run the same handler.

## Compatibility guarantee

- Every `/foulad/...` path keeps working until all clients have migrated **and** that has been
  verified from server logs (legacy calls are counted and logged; responses carry
  `Deprecation: true` and a `Link: <successor>; rel="successor-version"` header).
- Existing access and refresh tokens stay valid across the switch. No re-login is needed.
- Removal of `/foulad/...` will be announced with a date first; nothing is scheduled.

## Authentication contract (unchanged behaviour, new paths)

| Step | Request | Response |
| --- | --- | --- |
| Discover sign-in methods | `GET /sedra/app/auth/providers` (public) | `{ "providers": [{ "id": "apple", "name": "Apple" }, { "id": "google", "name": "Google" }] }`. Only enabled, public providers are listed. Developer sign-in never appears. |
| Apple | `POST /sedra/app/auth/apple` `{ identity_token, nonce (raw, 16–200 chars), full_name?, device_name? }` | `{ access_token, token_type: "Bearer", expires_in: 1800, refresh_token }` |
| Google | `POST /sedra/app/auth/google` `{ id_token, nonce?, device_name? }` | same |
| Developer (simulator/CI only) | `POST /sedra/app/auth/dev` `{ secret, email, device_name? }` | same; 404 when disabled |
| Refresh | `POST /sedra/app/auth/refresh` `{ refresh_token }` | new pair; reusing an old refresh token revokes the session (401) |
| Logout | `POST /sedra/app/auth/logout` (Bearer) | `{ ok: true }` |

A provider that is not configured on the server returns `409 conflict` ("Sign-in with X is not
configured"). Render buttons from `/auth/providers` so a server-side change needs no app release.
Central identity / SSO is **not** planned; if one is ever added it will appear in this list.

## Client migration steps

1. Change the base URL to `https://api.sedra.one/sedra/app` (one constant in SedraKit).
2. Change the health URL to `https://api.sedra.one/sedra/health`.
3. On the sign-in screen call `GET /auth/providers` and show only the returned providers
   (fall back to Apple + Google if the call fails, to stay usable offline).
4. If the app ever creates payment sessions, use `pp_sedra_sandbox`.
5. Run the app's API tests against both bases once, then ship.
6. Tell Sedra Core when the build is released, so legacy traffic can be checked before removal.

## Contracts

- Public App API (no super-admin routes): https://developers.sedra.one/openapi/app.json
  (YAML: `/openapi/app.yaml`, reference: https://developers.sedra.one/reference/app/)
- Super-admin routes: `contracts/app-admin.openapi.yaml` in the private repository sfoulad/sedra-internal-contracts (first-party only;
  not published on the developer portal)
- Capability catalog with schemas: `GET /sedra/app/capabilities` (app session)
