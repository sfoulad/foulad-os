# Infrastructure cost report (measured 2026-11-28)

## Railway: project Foulad-OS (Amsterdam), Hobby workspace

Measured with `railway metrics` after the full live acceptance suite, idle afterwards:

| Service | Memory (measured / cap) | CPU (measured / cap) | Volume |
| --- | --- | --- | --- |
| foulad-os-backend (API + worker, shared mode) | 213–235 MB / 768 MB (peak 326 MB under the 48-check suite, local prod build) | <0.01 idle, 0.08 under test / 0.5 vCPU | – |
| Postgres 18 | 79–118 MB / 512 MB | <0.01 / 0.5 vCPU | 177 MB |
| Redis | 14–15 MB / 256 MB | <0.01 / 0.25 vCPU | 84 MB |

Railway Hobby usage prices: memory $10/GB-month, CPU $20/vCPU-month, volume
$0.15/GB-month, egress $0.05/GB.

| Item | Estimate / month |
| --- | --- |
| Memory ≈ 0.35 GB average | $3.50 |
| CPU ≈ 0.01–0.03 vCPU average (dev traffic) | $0.20–0.60 |
| Volumes ≈ 0.26 GB | $0.04 |
| Egress (API ↔ Workers, light dev traffic, under 2 GB) | <$0.10 |
| **Foulad OS incremental Railway usage** | **≈ $4–5** (idle–light dev); worst-case ceiling set by caps |

This sits inside the **$5–10 target**. The Hobby plan's $5 subscription includes $5 of
usage, which is shared with the `foulad-infrastructure` project (WooCommerce
migration). Workspace limits ($20 soft / $30 hard) were **not changed**.

Cost controls applied: per-service caps (above), private networking for Postgres
and Redis (no egress), shared server+worker mode (one process instead of two), no
PR environments, CDN left off for the API, 7-day idempotency retention job, and
no always-on dev duplicates (local Docker for development).

Trade-off: under the 0.5 vCPU cap the API boots in about 15 s instead of about 2 s,
and checkout completion p99 is about 1 s. That is acceptable for development; raise
CPU before production traffic.

## Cloudflare (existing Workers Paid plan)

5 Workers (MCP gateway, two storefronts, media, backup ingest), 1 KV namespace, 1 Durable
Object class, 2 R2 buckets (media about 30 KB, backups about 0.6 MB/day with 14-day
retention). All well inside the plan's included requests, CPU, KV and R2 free tier:
**≈ $0 incremental** at development traffic.

## Not purchased (would need your approval)

| Option | Why you might want it | Rough cost |
| --- | --- | --- |
| Railway Pro | Volume backups + PITR, HA Postgres, alert monitors, more seats | $20/month subscription + usage |
| Separate worker service | Production traffic isolation | +$2–3/month |
| Railway custom domain + Cloudflare routes | Production URLs | $0 (DNS change needs approval) |
| Live payment gateway (Tap / MyFatoorah / APS) | Real payments | Merchant fees per transaction |
