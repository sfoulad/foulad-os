# Known limitations and outstanding external dependencies

## Needs your action

1. **GitHub billing lock.** GitHub Actions cannot start jobs ("account is locked due to a billing issue"). Resolve under GitHub → Settings → Billing.
2. **Railway GitHub access.** Grant the Railway GitHub app access to `sfoulad/foulad-os` (github.com/settings/installations → Railway → Repository access). Then I (or you) can enable deploy-on-push for `foulad/main`; until then deploys are triggered manually.
3. **Backup key escrow.** Store `BACKUP_ENCRYPTION_KEY` (Railway variable) in your password manager. Backups cannot be restored without it.
4. **Payment merchant accounts** (Tap / MyFatoorah / APS / BENEFIT via bank) and sandbox credentials, plus confirmation of the gateways your WooCommerce stores use today.
5. **Foulad ID** OIDC client registration for Foulad OS, and a test identity.
6. **R2 API token** (S3 credentials) if admin users should upload product images to R2.
7. **DNS approval** for production custom domains.
8. **Claude CLI login** on this Mac (`claude login`) to repeat the MCP check from Claude Code itself.

## Known technical limitations

- Merchant (non-platform) users cannot use core Medusa Admin screens; they get the Foulad OS page and API.
- Customer accounts are platform-global (one email, one account across brands); order history is brand-scoped.
- Multi-step Foulad writes (product + tenant link + inventory) are sequential after the core workflow, not one compensating workflow (fail-closed: an unlinked product is invisible).
- Backend rate limiting is per process (exact for one instance); it needs Redis before scaling out.
- Price sorting on the storefront happens after retrieval (max 48 per page).
- workers.dev has no CDN cache; public catalog reads use a 30 s isolate cache until custom domains exist.
- ACP/UCP are not implemented (deliberately; see agentic-commerce.md).
- Device integration is simulated; no hardware was tested.
- Medusa 2.23.1 was a 2-day-old patch release when pinned; watch upstream 2.23.x fixes.
- Dependabot reports 150 alerts on the default branch: **149 are in upstream's docs site (`www/`) and monorepo `yarn.lock`**, which are not deployed. The 1 Foulad alert (`ajv` ReDoS, moderate, transitive via `@rushstack`) was fixed with an npm override. `npm audit --omit=dev` is now **0 vulnerabilities** for backend, MCP gateway and storefront.
