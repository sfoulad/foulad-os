# Operational runbook

## Daily health

- `GET https://foulad-os-backend-production.up.railway.app/foulad/health`:
  `database: ok`, job heartbeats (`expire-approvals` every 15 min, `retention`
  daily, `database-backup` daily 02:30 Bahrain), `memory_mb`, `version`.
- Medusa Admin → **Foulad OS**: approvals queue, AI audit log, failed operations.
- Railway → Observability dashboard and service metrics; Cloudflare → Workers observability.

## Common tasks

| Task | How |
| --- | --- |
| Approve or reject an AI request | Admin → Foulad OS → Approvals |
| Issue / revoke an AI credential | Admin → Foulad OS → AI assistants |
| New business | `POST /admin/foulad/tenants` (platform admin) |
| Register a vending machine | `POST /admin/foulad/devices` |
| On-demand backup | `POST /admin/foulad/backups/run` (platform admin) |
| Logs | `railway logs --service foulad-os-backend`; `npx wrangler tail foulad-os-mcp` |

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
