# ADR 0003: One protocol-neutral capability registry for AI, REST, admin and future protocols
Status: accepted

**Decision.** Business operations are `defineCapability()` entries (Zod input,
scope, min role, action class, handler using Medusa workflows). A single `invoke()`
pipeline enforces authorization, tenancy, validation, idempotency, dry-run, approval
and audit. MCP tools and OpenAPI are generated from the registry.

**Consequences.** New protocols (A2A, ACP adapters for admin flows) are thin adapters.
No AI vendor lock-in. Security is reviewed in one place.
