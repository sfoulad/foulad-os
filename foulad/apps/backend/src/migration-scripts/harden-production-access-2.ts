import type { ExecArgs } from "@medusajs/framework/types"
import hardenProductionAccess from "./harden-production-access"

/**
 * Second pass of the production hardening (2026-11-29): the first pass removed developer sign-in links but no
 * platform admins or seeded password logins. This pass also treats every *.demo seed account as seeded and logs
 * what it finds. Production only; idempotent.
 */
export default async function hardenProductionAccessAgain(args: ExecArgs) {
  await hardenProductionAccess(args)
}
