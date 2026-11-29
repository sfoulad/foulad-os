# End-to-end evidence (2026-11-29)

All runs were local against Sedra Core (Medusa backend) and the MCP gateway in `wrangler dev`, started with
`--local-upstream localhost:8790`. They used QA identities (`*@example.com`) and the QA business `qa-shop` (a test
business). Production runs follow after deployment.

## Lifecycle: `tools/e2e/mcp-oauth-acceptance.mjs`: 18/18 passed

| # | Check | Result |
| --- | --- | --- |
| 1 | Discovery (RFC 8414) and dynamic client registration; S256 | ok |
| 2 | Sign-in on the Sedra page with the existing identity (email code); consent shows business, assistant (return host) and permissions | ok |
| 3 | CSRF: a consent post without the page token is refused | ok |
| 4 | Approve → redirect with `code` + `state` only to the registered URI; wrong PKCE verifier refused; existing session skips sign-in; token exchange; MCP `initialize` + `tools/list` | ok |
| 5 | Sedra Apple listing: `method: oauth_login`, assistant, scopes (no `payments:sensitive`); the replaced connection is revoked; owner notified | ok |
| 6 | Narrowing to read-only takes effect on the next tool call | ok |
| 7 | Disconnect in Sedra stops tool calls immediately | ok |
| 8 | Deny → `error=access_denied` + `state` | ok |
| 9 | Non-owners cannot authorize; forged consent, out-of-level scopes and `payments:sensitive` are refused by Core | ok |
| 10 | Sign-out ends the gateway session | ok |
| 11 | One-time connect code still works as an alternative | ok |
| 12 | **CIMD** with Claude Code's published document (`https://claude.ai/oauth/claude-code-client-metadata`): sign-in, consent, loopback redirect on a random port, token exchange (public client, PKCE, resource) | ok |
| 13 | Tool discovery and authorized execution: all tools annotated; read (`reports_business_overview`); write dry-run (`catalog_categories_create`); `website_publish` creates a human approval | ok |
| 14 | Refresh rotates; superseded refresh tokens are refused with `invalid_grant` | ok |
| 15 | RFC 7009 revocation of the access token → MCP 401 | ok |
| 16 | Disconnect in Sedra → the next refresh returns `invalid_grant` (grant removed) | ok |
| 17 | Malicious metadata and redirects are refused before consent: http metadata URL, private address (127.0.0.1), cloud metadata address (169.254.169.254), document `client_id` mismatch, redirect not in the document, non-loopback http redirect, `javascript:` redirect | ok |
| 18 | Existing Sedra API credentials still work as Bearer tokens | ok |

## Tool audit: `tools/e2e/mcp-tool-audit.mjs`: passed

140 tools: 75 read-only, 65 write (19 destructive). 0 static problems (titles, annotations, names, descriptions,
schemas, no catch-all parameters). Live read calls: 62 OK, 4 correctly handled, 9 need specific input, 0 failed. When
called faster than 120 per minute, the gateway answers with a clear rate-limit error. Inventory: `tools.md`.

## Unit and regression tests

- Gateway: `test/tool-annotations.test.mjs` 5/5; `test/oauth-flow.test.mjs` 3/3 (including the legacy credential form).
- Core: unit tests 90/90 (including 5 for AI authorization).
- Existing acceptance suites: merchant AI 10/10, app 53/53, core 47/47.
- Known stale test: `mcp-gateway/test/mcp-e2e.test.mjs` predates the rebrand. It expects a `midad_readonly` credential and `orders_refund` for an operator credential that lacks `payments:sensitive`. It needs updating; this is not a regression.

## Still to verify in production (after deploy and sign-in configuration)

1. Claude iPhone or web: add `https://mcp.sedra.one/mcp` → sign in with Google or Apple → choose the reviewer business → Allow → ask the five example prompts → check one approval in the Sedra app → disconnect in the Sedra app → confirm Claude must reconnect.
2. Claude Code: `claude mcp add --transport http sedra https://mcp.sedra.one/mcp` → `/mcp` (CIMD path).
3. Run `mcp-tool-audit.mjs` against production with the reviewer connection token.
