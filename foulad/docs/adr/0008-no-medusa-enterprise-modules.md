# ADR 0008: Do not use Medusa Enterprise Edition modules
Status: accepted

**Context.** Medusa's RBAC, OIDC auth and audit packages are licensed under
`ENTERPRISE-LICENSE.md`, not MIT.

**Decision.** Foulad OS implements its own tenant RBAC, audit log and Foulad ID OIDC
provider, and does not import, enable or derive from those packages (they are
installed transitively by `@medusajs/medusa` but stay disabled without a licence).
