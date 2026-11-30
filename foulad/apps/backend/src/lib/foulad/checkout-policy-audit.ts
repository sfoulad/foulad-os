import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { hashId } from "./provider-linking-audit"
import { checkoutPolicy, liveSignInMethods, type SignInMethods } from "./checkout-policy"

/**
 * Counts businesses that require sign-in at checkout and, of those, the ones that cannot take orders because no
 * eligible customer sign-in method is operational (ADR 0016, decision 4). Every query runs in a READ ONLY
 * transaction; nothing is changed. Ids are reported as 12-character hashes only.
 */
export async function auditCheckoutPolicies(c: any, methods: SignInMethods = liveSignInMethods(), env: Record<string, string | undefined> = process.env) {
  const pg = c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  return pg.transaction(async (trx: any) => {
    await trx.raw("set transaction read only")
    const { rows } = await trx.raw("select id, settings from foulad_tenant where deleted_at is null")
    const requiring = (rows as any[]).filter((t) => checkoutPolicy(t, methods, env).sign_in_required)
    const blocked = requiring.filter((t) => !checkoutPolicy(t, methods, env).sign_in_available)
    return {
      operational_methods: methods,
      businesses: rows.length,
      requiring_sign_in: requiring.length,
      blocked_no_eligible_method: blocked.length,
      blocked_hashes: blocked.map((t: any) => hashId(t.id)),
    }
  })
}
