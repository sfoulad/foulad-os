# ADR 0015: Sedra MCP is a merchant-facing capability only
Status: accepted (owner decision, 2026-11-30)

(Numbers 0012 to 0014 are taken by branch `docs/governance-ai-policy-2026-11-30`.)

## Decision

Sedra MCP is exclusively a merchant-facing capability.

- No Platform Admin or Super Admin tools are offered through MCP.
- An account that is both a platform administrator and a merchant operates strictly within its merchant permissions
  over MCP.
- People select and switch between the businesses they are authorised to manage.
- The existing owner, manager, operator and viewer permissions are respected.
- Business isolation and approval requirements are enforced in Sedra Core.
- Platform-wide revenue, merchant directories, infrastructure settings and administrative operations are never exposed.
- No privilege escalation through MCP tokens or tool calls.
- The same rules apply to Claude, ChatGPT and every future MCP client.
- Platform administration stays exclusively in Sedra's authorised administration interfaces (the Sedra app's
  administration screens on `/sedra/app/admin/*` and the platform console on `/admin/*`).

## Rationale

An MCP connection is a long-lived credential held by a third-party assistant and exposed to prompt injection from
business and customer content. Its blast radius must be one business and one role, chosen by that business's owner.
Platform powers (every business, platform revenue, customer directories, infrastructure) are never needed to run a
business, and they would turn one leaked token or one injected instruction into a platform-wide incident. Keeping
the rule in Core, not only in the gateway, means a header-capable client calling the Agent API directly, a future
gateway, or a gateway bug cannot widen access.

## Enforcement points

1. **One Core guard** (`apps/backend/src/lib/foulad/merchant-only.ts`):
   - `merchantOnlyActor` drops platform administration (and QA-reviewer powers) and keeps only the business memberships.
   - `actorFromApiKey` (`actor.ts`) always returns it for `sdr_ai_`, `sdr_int_` and legacy `fos_` credentials. Every
     OAuth grant of the MCP gateway carries one of these.
   - `invoke` (`pipeline.ts`) applies it again to every machine actor and to every request on the `mcp` channel,
     whoever the actor is.
   - There is no platform-administration scope. `platform:read` is the merchant's own "which businesses and features
     can I use".
2. **Platform-only capabilities.** They are refused with 403 by the pipeline. They are not described in the
   credential's catalog (`GET /sedra/agent/capabilities`, `platform.capabilities`), and the gateway never lists or
   calls them (`mcpCapabilities` in `apps/mcp-gateway/src/tools.ts`).
3. **Role-aware listing.** A capability is `usable` only when one of the credential's businesses grants its minimum
   role (`usableBy`). Core still checks the exact business, role, permission, module and status on every call.
4. **Administration routes refuse credentials.** `appRoute` (`api/foulad/app/_route.ts`) answers 403
   `api_credential_not_allowed` to any API or connection credential before any session lookup. This covers every
   `/sedra/app/*` route, including all of `/sedra/app/admin/*`, which also require a platform administrator session.
   `/admin/*` accepts only Medusa user sessions.
5. **No credential beyond membership.**
   - Issuing a credential (`issueApiClient`), the OAuth consent (`authorizationOptions`, `authorizeAssistant`), connect
     codes and connection changes (`updateConnection`) evaluate the person by their memberships only.
   - A platform administrator can create an MCP-usable credential only for businesses they own as a member.
   - The single exception is the platform administration console (`/sedra/app/admin/api-clients`,
     `/admin/foulad/api-clients`, `platformConsole: true`). It is audited, and the credential it issues is still
     merchant-only when used.
6. **Approvals stay in Core.**
   - Sensitive and money capabilities called by a credential only create approval requests (`pipeline.ts`).
   - `decideApproval` accepts only a person. No capability decides approvals.
7. **Every client is treated the same.** Client identity (verified CIMD or not) only changes labels on the consent
   page and in the app. It never changes scopes, roles or tools.

## Business switching

- **Today:** one connection serves exactly one business.
  - OAuth consent and connect codes create one membership.
  - `select_business` only sets the session's default `tenant`, and Core checks it against the connection's own
    memberships on every call. A business outside the grant answers `tenant_forbidden`, exactly like an unknown one.
  - To work on several businesses, a person connects the assistant once per business. In Claude this means one
    connector per business, or reconnecting with another business chosen on the consent page.
  - Credentials issued by the platform administration console may list up to 50 businesses. They follow the same rules.
- **Follow-up design (not implemented):** one grant covering several businesses.
  - **Consent:** lists the businesses the person owns, each with its own access level. Core creates one membership
    per chosen business and records `authorized_by` per business.
  - **Revocation:** `revokeConnectionsAuthorizedBy` already detaches one business from a multi-business connection
    when its authorizer leaves.
  - **Switching:** `select_business` stays a default only. The tool list is filtered per selected business (role and
    modules), and the gateway sends `notifications/tools/list_changed` after a switch.
  - **Limit:** no business can be added to a grant after consent without a new consent by that business's owner.
  - **Before building:** owner approval of the consent page, a migration-free data shape (memberships already support
    it), and the tests below extended to two businesses with different roles.

## Mandatory tests

Any future MCP change must keep these passing:

- **Core unit tests:** `apps/backend/src/lib/foulad/__tests__/mcp-merchant-only.unit.spec.ts`. They cover the guard,
  the platform-only refusal and catalog, platform-wide data, roles, isolation and switching, approvals, issuance and
  consent for administrators, and the refusal on the app and administration API.
- **Gateway tests:** `apps/mcp-gateway/test/merchant-only.test.mjs`. They cover tool listing, platform-only calls, and
  the absence of any client-specific path.
- **End-to-end checks MO1 to MO7:** `tools/e2e/mcp-merchant-only-checks.mjs`, run by the MCP regression suite
  (`tools/e2e/mcp-acceptance.mjs`) locally and in CI, and on production test businesses with the QA identity (read-only
  checks and refusals; MO7 runs locally only).

A new capability that is not tenant-scoped must be added to the reviewed list in the unit test, after a review for
platform-wide data.

## Consequences

- The MCP tool list no longer includes tools the connection's role always refused. Examples are `domains_add` and
  `business_profile_update` for Assistant access, and manager-level reads for Read-only access.
- An account that is also a platform administrator now sees its own businesses on the consent page. Previously it saw
  none. It can no longer connect a business it does not own.
- The merchant credential screen (`/sedra/app/businesses/:tenant/api-clients`) requires ownership by membership.
  Platform administrators issue credentials for other businesses from the administration console.
