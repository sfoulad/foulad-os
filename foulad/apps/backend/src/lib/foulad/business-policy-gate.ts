import { checkPolicies, type Violation } from "./business-policy"
import type { CapabilityContext } from "./registry"

/**
 * Business policy enforcement gate (PROPOSAL, not in the release queue; see the PR description for the reviewer's
 * requirements before it may ship).
 *
 * Pipeline hook for capabilities that have a policy adapter (business-policy.ts: promotions.create,
 * catalog.prices.bulk_update). Assistants (API clients) are blocked by "block" violations; people, and approved
 * executions, get warnings. If the check itself fails, assistants are refused (fail closed) and people are warned.
 */
export async function policyGate(ctx: CapabilityContext, capability: string, input: any, o: { approved?: boolean } = {}):
  Promise<{ block: Violation[] | null; warnings: Violation[]; unavailable?: boolean } | null> {
  const enforce = ctx.actor.type !== "user" && !o.approved
  try {
    const r = await checkPolicies(ctx, capability, input)
    if (!r || !r.violations.length) return null
    const blocking = r.violations.filter((v) => v.enforcement === "block")
    return enforce && blocking.length ? { block: r.violations, warnings: [] } : { block: null, warnings: r.violations }
  } catch (e) {
    ctx.container.resolve("logger")?.warn?.(`[business-policy] check failed for ${capability}: ${(e as Error).message}`)
    return enforce ? { block: [], warnings: [], unavailable: true } : null
  }
}
