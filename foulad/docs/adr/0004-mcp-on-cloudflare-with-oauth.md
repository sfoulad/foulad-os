# ADR 0004: Remote MCP gateway on Cloudflare Workers with OAuth 2.1
Status: accepted

**Decision.** Cloudflare Agents SDK (`McpAgent`, Durable Objects per session) +
`workers-oauth-provider` (OAuth 2.1, PKCE, DCR, RFC 9728). The consent step accepts
a revocable Foulad credential, which is stored encrypted in the grant props. Opaque
Foulad credentials are also accepted directly via `resolveExternalToken`. The
backend re-authorizes every call.

**Consequences.** Works with Claude connectors and header-capable clients. The
gateway holds no business data. A single sign-on option can replace the paste step later.
