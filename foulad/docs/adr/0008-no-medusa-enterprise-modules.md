# ADR 0008: Do not use Medusa Enterprise Edition modules
Status: accepted

**Context.** Medusa's RBAC, OIDC auth and audit packages are licensed under
`ENTERPRISE-LICENSE.md`, not MIT.

**Decision.** Sedra implements its own tenant RBAC, audit log and sign-in provider
registry, and does not import, enable or derive from those packages (they are
installed transitively by `@medusajs/medusa` but stay disabled without a licence).
