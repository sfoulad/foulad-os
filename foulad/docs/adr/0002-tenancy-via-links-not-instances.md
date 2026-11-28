# ADR 0002: Multi-tenancy with a tenant module and module links (single instance)
Status: accepted

**Context.** Medusa has one Store per instance; sales channels are not a security
boundary. One instance per business is the strongest isolation but multiplies cost
(about $4–6/month each at idle) and operations.

**Decision.** One Medusa instance. A `foulad_tenant` module owns resources through
links. Every non-storefront access path goes through tenant-aware code (capability
pipeline, Foulad routes, middlewares). The core Admin API is restricted to platform admins.

**Consequences.** Cheap and centrally operable. Merchant staff get Foulad pages, not
core Admin screens. Independent third-party merchants can later get dedicated
instances with the same code.
