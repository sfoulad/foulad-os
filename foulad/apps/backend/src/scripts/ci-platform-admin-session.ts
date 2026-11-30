import fs from "fs"
import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { issueSession, userForIdentity } from "../lib/foulad/app-auth"
import { isTestEmail } from "../lib/foulad/test-accounts"

/**
 * Seeded test platform administrator for CI (and local runs that mirror CI).
 *
 *   npx medusa exec ./src/scripts/ci-platform-admin-session.ts      (after seed-demo)
 *
 * CI runs the server with NODE_ENV=production, where developer sign-in sessions are never platform administrators.
 * Instead of a development bypass, this seed-time script creates (or reuses) the configured platform administrator
 * (FOULAD_SUPERADMIN_EMAILS) through the normal account code path and issues an ordinary app session for it with
 * the normal session code. No server code changes and no new sign-in route: the session is a regular row the server
 * validates like any other, issued by someone with direct database access at seed time.
 *
 * The tokens go only into the seed secrets file (FOULAD_SEED_OUTPUT, mode 0600) as `platform_admin_session`.
 * They are never printed. The acceptance suites prefer this session and fall back to developer sign-in.
 *
 * Refuses to run in a production runtime: any RAILWAY_* variable, NODE_ENV other than development/test, a
 * superadmin address outside the reserved test domains, or a database that is not on this machine.
 */
export const SESSION_PROVIDER = "ci_seed"

export function refusal(env: NodeJS.ProcessEnv = process.env): string | null {
  const railway = Object.keys(env).filter((k) => k.startsWith("RAILWAY_"))
  if (railway.length) return `RAILWAY_* variables are present (${railway.join(", ")}); this script never runs on Railway`
  if (!["development", "test"].includes(String(env.NODE_ENV))) return `NODE_ENV is ${env.NODE_ENV ?? "(unset)"}; only development or test`
  const emails = (env.FOULAD_SUPERADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
  if (emails.length !== 1) return "FOULAD_SUPERADMIN_EMAILS must name exactly one address"
  if (!isTestEmail(emails[0])) return "FOULAD_SUPERADMIN_EMAILS must be a reserved test address (*.test, *.example, example.com, ...)"
  let host = ""
  try { host = new URL(String(env.DATABASE_URL)).hostname } catch { return "DATABASE_URL is not a URL" }
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) return "DATABASE_URL is not a database on this machine"
  return null
}

export default async function ciPlatformAdminSession({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const why = refusal()
  if (why) throw new Error(`Refusing to issue a seeded platform-admin session: ${why}`)
  const email = String(process.env.FOULAD_SUPERADMIN_EMAILS).trim().toLowerCase()
  const out = process.env.FOULAD_SEED_OUTPUT || ".seed-secrets.json"

  // Normal account path: creates or reuses the user for this address; the configured-superadmin bootstrap grants
  // platform administration (FOULAD_SUPERADMIN_EMAILS, never client input). The identity's provider has no
  // registered sign-in method, so it can never be used to sign in.
  const userId = await userForIdentity(container, { provider: SESSION_PROVIDER, subject: `${SESSION_PROVIDER}:${email}`, email, emailVerified: true, privateRelay: false, name: "CI Platform Admin" })
  const tokens = await issueSession(container, userId, SESSION_PROVIDER, "ci-seeded-platform-admin")

  const secrets: Record<string, any> = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {}
  secrets.platform_admin_session = { email, user_id: userId, access_token: tokens.access_token, refresh_token: tokens.refresh_token, issued_at: new Date().toISOString() }
  fs.writeFileSync(out, JSON.stringify(secrets, null, 2), { mode: 0o600 })
  fs.chmodSync(out, 0o600)
  logger.info(`Seeded platform-admin session for ${email} written to ${out} (platform_admin_session; tokens not shown)`)
}
