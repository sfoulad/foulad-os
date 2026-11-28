# AI administration and MCP (bring your own AI)

Foulad OS does not embed an AI assistant and needs no AI vendor account or API key.
External assistants operate it through **MCP** (Model Context Protocol) or the
equivalent **REST Agent API**. Both call the same governed capabilities.

- MCP endpoint: `https://foulad-os-mcp.sameh-0d2.workers.dev/mcp` (Streamable HTTP)
- OAuth 2.1 authorization server on the same origin: `/.well-known/oauth-authorization-server`,
  dynamic client registration `/register`, PKCE S256, protected-resource metadata (RFC 9728)
- REST: `POST https://foulad-os-backend-production.up.railway.app/foulad/agent/invoke/<capability>`
  ([OpenAPI](https://foulad-os-backend-production.up.railway.app/foulad/openapi))
- Tools: [mcp-tool-catalog.md](mcp-tool-catalog.md)

## 1. Issue a credential (human, once per assistant)

Medusa Admin → **Foulad OS** → **AI assistants** → choose permissions (Read only /
Operator), business and role → **Issue credential**. Copy the `fos_ai_…` token
(shown once). Revoke it there at any time; revocation is immediate.

## 2a. Claude (claude.ai / Claude Desktop) with your existing subscription

Settings → Connectors → **Add custom connector** → URL
`https://foulad-os-mcp.sameh-0d2.workers.dev/mcp`. Claude opens the Foulad OS
authorization page; paste the credential once. Claude then holds only an OAuth
token, never the credential. Availability of custom connectors depends on
your Claude plan and client version.

## 2b. Claude Code

```bash
claude mcp add --transport http foulad-os https://foulad-os-mcp.sameh-0d2.workers.dev/mcp --header "Authorization: Bearer fos_ai_..."
```

(Or omit `--header` and complete the OAuth flow with `/mcp` inside Claude Code.)

## 2c. Any other MCP client (ChatGPT, Gemini, local models, future tools)

Point it at the same URL with OAuth, or with the Bearer credential if the client
supports custom headers. Clients without MCP can call the REST Agent API directly.

## How a session looks

1. `tenants_list`: which businesses you may operate.
2. `select_business`: sets the default `tenant` for the session.
3. Read freely; for writes pass an `idempotency_key` and try `dry_run: true` first.
4. Sensitive tools (refunds, deletions, bulk price changes) return
   `pending_approval`; a human approves in Medusa Admin → Foulad OS → Approvals.

## Guarantees

- No SQL, shell, raw database or arbitrary admin commands exist as tools.
- Every call is authorized by scope and role and audited, with redacted input.
- Results containing business- or customer-authored text are marked untrusted, with
  a notice telling the model not to follow embedded instructions.
- Rate limits: 120 tool calls per minute per identity at the edge, plus backend per-class limits.

## Honest limits

- Interactive Claude subscriptions are for interactive use. They are not a licence
  for unlimited unattended automation; long-running unattended agents should use
  an API plan or another runtime you control.
- The authorization page asks for a Foulad credential. Signing in with Foulad ID
  instead is planned (see [identity.md](identity.md)).
- Verified with the official MCP TypeScript SDK client (Streamable HTTP, Bearer and
  full OAuth + PKCE flows) against the live gateway. A run through the `claude` CLI
  on this machine was blocked by an expired local Claude login; run the 2b
  command yourself to confirm.
