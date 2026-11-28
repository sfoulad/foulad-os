# Railway: free features in use and the Observability dashboard

| Feature | Cost | Status |
| --- | --- | --- |
| Private networking (Postgres, Redis) | free | **On**: no egress charges for DB and Redis traffic |
| Health checks + restart on failure | free | **On**: `/health`, 300 s window, 5 retries |
| Per-service resource limits | free | **On**: caps prevent runaway usage (see cost report) |
| Watch paths | free | **On**: only `/foulad/apps/backend/**` triggers deploys |
| Observability dashboard | free | **On**: 12 panels, see below |
| Logs (deploy, build, HTTP, network) | free | Reviewed: 0 errors, 0 HTTP 5xx; the one recurring warning was fixed |
| Rollbacks from stored images | free | **Tested** |
| CDN caching | free | **Off on purpose**: the API varies by publishable key and auth; Cloudflare serves the edge |
| PR environments | usage-billed | **Off**: each would run a full stack |
| Volume backups / PITR / HA | Pro | Not available on Hobby; replaced by encrypted R2 backups |
| Alert monitors on dashboard panels | Pro | Not available on Hobby |

## Dashboard "Foulad-OS" (Railway → project → Observability)

1. Foulad-OS spend (current and estimated)
2. Usage by resource (memory, CPU, network, disk)
3. Backend memory vs limit
4. Backend CPU vs limit
5. Postgres + Redis memory
6. Egress
7. API requests
8. API latency
9. API status ratio
10. Database volume disk
11. Backend errors and warnings (logs)
12. HTTP 5xx (logs)

Weekly routine: check panels 1, 3, 4 and 11, and the Foulad OS admin page (approvals,
failed operations, job heartbeats).
