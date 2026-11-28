# ADR 0005: Shared server+worker mode with per-service caps
Status: accepted

**Decision.** Run Medusa in `shared` worker mode (one process) with Redis-backed
event bus, workflow engine, locking and cache. Cap the backend at 0.75 GB / 0.5 vCPU,
Postgres at 0.5 GB / 0.5 vCPU, Redis at 0.25 GB / 0.25 vCPU.

**Consequences.** About $4–5/month incremental. Background jobs and subscribers
verified working. Boot about 15 s and p99 about 1 s on checkout under the CPU cap.
Split into `server` + `worker` services when traffic grows (runbook).
