# Known limitations and outstanding external dependencies

## Needs your action

1. **Backup key escrow.** Store `BACKUP_ENCRYPTION_KEY` (Railway variable) in your password manager. Backups cannot be restored without it.
2. **Payment merchant accounts** (Tap / MyFatoorah / APS / BENEFIT via bank) and sandbox credentials, plus confirmation of the gateways your WooCommerce stores use today.
4. **R2 API token** (S3 credentials) if admin users should upload product images to R2.
5. **DNS approval** for production custom domains.
6. **Claude CLI login** on this Mac (`claude login`) to repeat the MCP check from Claude Code itself.

8. **iOS app identifiers:** the app's **bundle ID** and **Apple Team ID** (for Sign in with Apple, `APPLE_AUDIENCES`), the **Google iOS OAuth client ID** (`GOOGLE_AUDIENCES`), and an **APNs Auth Key (.p8)** with its key ID (push). Until then, the app can only use the developer sign-in.
9. **Super-admin login email(s)** to put in `FOULAD_SUPERADMIN_EMAILS`: the Apple or Google account(s) you will sign in with. If Apple "Hide my email" is used, tell us the relay address after the first sign-in.

## Known technical limitations

- Merchant (non-platform) users cannot use core Medusa Admin screens; they get the Sedra page and API.
- Customer accounts are platform-global (one email, one account across brands); order history is brand-scoped.
- Multi-step Foulad writes (product + tenant link + inventory) are sequential after the core workflow, not one compensating workflow (fail-closed: an unlinked product is invisible).
- Backend rate limiting is per process (exact for one instance); it needs Redis before scaling out.
- Price sorting on the storefront happens after retrieval (max 48 per page).
- workers.dev has no CDN cache; public catalog reads use a 30 s isolate cache until custom domains exist.
- ACP/UCP are not implemented (deliberately; see agentic-commerce.md).
- Device integration is simulated; no hardware was tested.
- **Developer sign-in on production** (`FOULAD_DEV_AUTH_SECRET`) stays for the automated suites and simulator tests, restricted since 2026-11-29: reserved test addresses only, never platform admin, test businesses only. Platform-admin regression checks run locally. Remove the variable to switch developer sign-in off entirely (the production suites then stop working).
- Marketplace commission is calculated on line value before order-level discounts; vendor payouts are reported, not transferred.
- Medusa 2.23.1 was a 2-day-old patch release when pinned; watch upstream 2.23.x fixes.
- Dependabot reports 150 alerts on the default branch: **149 are in upstream's docs site (`www/`) and monorepo `yarn.lock`**, which are not deployed. The 1 Foulad alert (`ajv` ReDoS, moderate, transitive via `@rushstack`) was fixed with an npm override. `npm audit --omit=dev` is now **0 vulnerabilities** for backend, MCP gateway and storefront.
