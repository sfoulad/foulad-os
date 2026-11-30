import type { MedusaContainer } from "@medusajs/framework/types"
import { auditCheckoutPolicies } from "../lib/foulad/checkout-policy-audit"

/**
 * READ-ONLY, runs once at deploy (changes nothing): businesses whose stored checkout setting requires sign-in while
 * no eligible customer sign-in method is operational (ADR 0016, decision 4). Their setting is kept and enforced
 * (checkout refused, sign_in_unavailable); this only counts them. Logs aggregates and 12-character hashed ids, never
 * names, handles or raw ids. Never fails a deploy.
 */
export default async function checkoutPolicyAudit({ container }: { container: MedusaContainer }) {
  const log = container.resolve("logger")
  try {
    const summary = await auditCheckoutPolicies(container)
    log.info(`[sedra] checkout policy audit (read-only, nothing changed): ${JSON.stringify(summary)}`)
  } catch (e: any) {
    log.warn(`[sedra] checkout policy audit skipped: ${String(e?.message ?? e).slice(0, 200)}`)
  }
}
