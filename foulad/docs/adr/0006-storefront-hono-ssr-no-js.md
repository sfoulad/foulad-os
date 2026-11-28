# ADR 0006: Storefront foundation as Hono SSR on Workers, no client JavaScript
Status: accepted

**Decision.** One Worker codebase, one deployment per brand, branding from the tenant
record. Server-rendered HTML with plain forms, which allows `script-src 'none'`.
Measured 31–41 ms TTFB from Bahrain.

**Consequences.** Fast, secure and cheap, with no framework lock-in. Richer client
interactivity (e.g. instant search) can be added per brand later, or any other
frontend can use the same Store API.
