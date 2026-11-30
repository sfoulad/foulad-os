# Operational runbook

## Daily health

- `GET https://api.sedra.one/sedra/health`:
  `database: ok`, job heartbeats (`expire-approvals` every 15 min, `retention`
  daily, `database-backup` daily 02:30 Bahrain), `memory_mb`, `version`.
- Medusa Admin → **Sedra**: approvals queue, AI audit log, failed operations.
- Railway → Observability dashboard and service metrics; Cloudflare → Workers observability.

### Platform health in the app (`GET /sedra/app/admin/health`, super admin)

Per-service checks, cached for 30 s: `postgres`, `redis`, `background_jobs`, `mcp`, `website`, `developer_portal`,
`storefront_midad`, `storefront_market` and `backend_event_loop`. Statuses are measured and never smoothed: an HTTP
probe is `degraded` above 2,500 ms and `down` on a 5xx, a timeout (4 s) or a network error. `overall` is the worst status.
Probe latencies are measured with `performance.now()`.

- **`backend_event_loop`** (Backend event loop): event-loop delay of the backend process
  (`perf_hooks.monitorEventLoopDelay`, 20 ms sampling) over the last 30 to 60 s: `p99_ms`, `max_ms`, `mean_ms`,
  `window_s`, `threshold_ms`. It is `degraded` when p99 > 200 ms. A blocked event loop delays every request in the process.
- **`backend_busy`** on a probe: the backend's event loop was blocked for more than 200 ms at least once while that
  probe was in flight. The probe also carries `event_loop_p99_ms` and `event_loop_max_ms` for that window. The probe's
  status stays as measured; the flag only explains it. The storefront Workers call back into this backend, so a busy
  backend makes the storefront probes slow too.
- Every computation logs one line: `[sedra-health] event_loop status=… p99=…ms max=…ms window=…s`, followed by
  `backend_busy: <probe>(<latency> ms, loop max <n> ms)` when a probe was affected. The line is logged at warn level
  when the loop is degraded or a probe was affected, and at info level otherwise.

When the storefronts show Degraded together with `backend_busy` and a degraded `backend_event_loop`, the cause is
CPU work in the backend (for example a heavy admin report), not the storefront. Look at what the backend was serving
at that time in the HTTP logs.

## Common tasks

| Task | How |
| --- | --- |
| Approve or reject an AI request | Admin → Sedra → Approvals |
| Issue / revoke an AI credential | Admin → Sedra → AI assistants |
| New business | `POST /admin/foulad/tenants` (platform admin) |
| Register a vending machine | `POST /admin/foulad/devices` |
| On-demand backup | `POST /admin/foulad/backups/run` (platform admin) |
| Logs | `railway logs --service sedra-backend`; `npx wrangler tail foulad-os-mcp` |

## Incidents

- **API down:** check Railway deployment logs; restart the deployment; roll back if a recent deploy.
- **High memory:** the service is capped at 0.75 GB; Node heap at 384 MB. Look for traffic
  spikes in HTTP logs; scale by splitting worker mode (below) before raising limits.
- **Suspicious AI behaviour:** revoke the credential (immediate), review
  `operations.audit_log`, reject pending approvals.
- **Leaked secret:** rotate in Railway or Cloudflare, redeploy; API client and device
  secrets are revoked and re-issued.

## Restore

```bash
# 1 fetch (Cloudflare account access required; the bucket is private)
npx wrangler r2 object get foulad-os-backups/db/foulad-os-<ts>.dump.enc --file foulad-os-<ts>.dump.enc --remote
# 2+3 decrypt and restore into an EMPTY Postgres 18 database
BACKUP_ENCRYPTION_KEY=<key> TARGET_DATABASE_URL=postgres://... foulad/tools/backup/restore.sh foulad-os-<ts>.dump.enc
# 4 point DATABASE_URL at the restored database and redeploy
```
Restore drill executed 2026-11-28: production backup restored into a fresh Postgres 18
with all tenants, products, orders, customers and audit rows present.

## Scaling path

1. Split processes: a second Railway service from the same image with
   `MEDUSA_WORKER_MODE=worker`, and set the API to `server` (+~$2–3/mo).
2. Raise API limits, then add replicas (needs Redis-backed rate limiting, which is planned).
3. Postgres: Railway Pro for volume backups, PITR and HA when revenue justifies it.
