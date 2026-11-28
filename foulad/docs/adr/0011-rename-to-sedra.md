# ADR 0011: Product renamed to Sedra
Status: accepted (2026-11-28)

**Decision.** All user-facing branding becomes Sedra. The GitHub repository is renamed
(`sfoulad/sedra`; GitHub redirects old URLs, and fork provenance is unchanged), as are
the Railway project and service, and new credential and invite prefixes (`sdr_`, `SDR-`).
Internal identifiers keep their names (see [naming.md](../naming.md)) to avoid data
migrations and broken credentials.

**Consequences.** No downtime and no invalidated credentials. A full move to Sedra
hostnames happens with the domain.
