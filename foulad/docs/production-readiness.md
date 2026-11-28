# Production readiness assessment

**Verdict: not production-ready yet.** It is a deployed, tested development foundation.

| Requirement | State | Needed for production |
| --- | --- | --- |
| Real payments | Sandbox only | Integrate and certify a live Bahrain PSP (Tap recommended), webhook reconciliation, PCI scope review (hosted fields/pages) |
| Domains and TLS on own zones | workers.dev / up.railway.app | Custom domains (your approval), HSTS, Cloudflare WAF rules |
| Backups | Nightly encrypted logical backups, 14-day retention, restore tested | Off-machine copy of `BACKUP_ENCRYPTION_KEY`; consider Railway Pro PITR |
| Monitoring and alerting | Railway dashboard; no alert monitors (Pro) | Pro monitors or an external uptime monitor; on-call contact |
| CI/CD | GitHub Actions CI + security green; Railway deploy-on-push enabled | Branch protection requiring foulad-ci before merge |
| Capacity | 0.5 vCPU / 0.75 GB, single instance | Raise CPU, split worker, load test, Redis-backed rate limiting before replicas |
| Merchant self-service | Sedra page + API | Tenant-scoped merchant dashboard |
| Identity | Apple/Google sign-in (app), email/password (staff, customers) | MFA for platform admins; central SSO when available |
| Legal / compliance | – | Privacy policy, terms, PDPL (Bahrain Personal Data Protection Law) review, VAT invoicing format |
| Email / notifications | Not configured | Notification provider (order emails, password reset) |
| Data migration from WooCommerce | Not started (by design) | Migration tooling and dry runs per store |
