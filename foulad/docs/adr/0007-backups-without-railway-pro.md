# ADR 0007: Encrypted logical backups to R2 (Railway volume backups require Pro)
Status: accepted

**Decision.** Nightly `pg_dump` (v18) inside the backend, encrypted with AES-256-GCM
before leaving Railway, uploaded through a write-only Worker to a private R2 bucket
with 14-day lifecycle. Restore tooling plus a tested drill.

**Consequences.** About $0 extra. RPO up to 24 h (on-demand backup available before
risky changes). Point-in-time recovery needs Railway Pro.
