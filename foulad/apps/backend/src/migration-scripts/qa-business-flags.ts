import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TENANT_MODULE } from "../modules/tenant"
import { AGENT_GOVERNANCE_MODULE } from "../modules/agent-governance"
import { hashId } from "../lib/foulad/qa-metrics-audit"
import { isSedraMarketplace } from "../lib/foulad/architecture"
import { testTenantFlagSql } from "../lib/foulad/production-metrics"

/**
 * One-time, owner-approved QA flags (owner approval 2026-11-30). Sets the authoritative test-business flag
 * (`settings.test_business = true`) on:
 *  1. qa-sedra-app-1, identified by its exact id AND its handle, confirmed by the 12-character sha256 hash the #65
 *     deploy audit logged (4b6849aa4b54). If the row found by id and the row found by handle are not the same row,
 *     or the hash differs, nothing is changed for it and a warning is logged.
 *  2. The permanent QA fixtures qa-shop and qa-market (exact handles), when they are not flagged yet.
 *
 * Nothing else changes: only `settings.test_business` is written (other settings keys are preserved). Status is never
 * changed and nothing is reactivated (the owner reactivates qa-sedra-app-1 himself). The Sedra Marketplace can never
 * be flagged (same rule as the admin API).
 *
 * One platform audit row per change (capability admin.tenants.test_business, like the admin API, actor
 * system/migration). Idempotent: an already flagged business is left alone and gets no audit row. Logs handle
 * labels and 12-character hashes only. Never fails a deploy.
 */
export const QA_SEDRA_APP_1 = { handle: "qa-sedra-app-1", id: "ten_01M8H7213HZ8F8QN21A9WFA61M", hash: "4b6849aa4b54" }
export const PERMANENT_QA_HANDLES = ["qa-shop", "qa-market"] as const
export const APPROVAL = "owner approval 2026-11-30"
const ACTOR_ID = "migration:qa-business-flags"

type Target = { handle: string; id?: string; hash?: string }
type Outcome = { handle: string; tenant_hash?: string; outcome: "flagged" | "already_flagged" | "not_found" | "refused"; reason?: string }
export type QaFlagsResult = { results: Outcome[]; changed: number; unflagged_qa_handles: { count: number; tenant_hashes: string[] } | { error: string } }

const parse = (s: any) => {
  if (typeof s !== "string") return s ?? {}
  try { return JSON.parse(s) ?? {} } catch { return {} }
}

/** Resolves a target: by handle, and also by id when one is given. Both must name the same row, with the expected hash. */
async function resolveTarget(svc: any, t: Target): Promise<{ tenant?: any; outcome?: Outcome }> {
  const [byHandle] = await svc.listTenants({ handle: t.handle }, { take: 1 })
  if (!t.id) return byHandle ? { tenant: byHandle } : { outcome: { handle: t.handle, outcome: "not_found" } }
  const [byId] = await svc.listTenants({ id: t.id }, { take: 1 })
  if (!byId && !byHandle) return { outcome: { handle: t.handle, outcome: "not_found" } }
  if (!byId || !byHandle || byId.id !== byHandle.id || byId.handle !== t.handle) {
    return { outcome: { handle: t.handle, outcome: "refused", reason: "id_and_handle_do_not_match", tenant_hash: byHandle ? hashId(byHandle.id) : byId ? hashId(byId.id) : undefined } }
  }
  if (t.hash && hashId(byId.id) !== t.hash) return { outcome: { handle: t.handle, outcome: "refused", reason: "hash_mismatch", tenant_hash: hashId(byId.id) } }
  return { tenant: byId }
}

export async function applyQaBusinessFlags(container: any, targets: Target[] = [QA_SEDRA_APP_1, ...PERMANENT_QA_HANDLES.map((handle) => ({ handle }))]): Promise<QaFlagsResult> {
  const svc = container.resolve(TENANT_MODULE)
  const gov = container.resolve(AGENT_GOVERNANCE_MODULE)
  const results: Outcome[] = []
  for (const target of targets) {
    try {
      const { tenant, outcome } = await resolveTarget(svc, target)
      if (outcome) { results.push(outcome); continue }
      const tenant_hash = hashId(tenant.id)
      const settings = parse(tenant.settings)
      if (settings.test_business === true) { results.push({ handle: target.handle, tenant_hash, outcome: "already_flagged" }); continue }
      if (isSedraMarketplace({ ...tenant, settings })) { results.push({ handle: target.handle, tenant_hash, outcome: "refused", reason: "sedra_marketplace" }); continue }
      // Only settings.test_business changes. Status, mode, name and every other settings key stay as they are.
      await svc.updateTenants({ id: tenant.id, settings: { ...settings, test_business: true } })
      await gov.createAuditLogs({
        actor_type: "system", actor_id: ACTOR_ID, tenant_id: tenant.id, capability: "admin.tenants.test_business", action_class: "sensitive",
        status: "success", channel: "migration", input_redacted: { test_business: true, approval: APPROVAL } as any,
        result_summary: { tenant_id: tenant.id, handle: tenant.handle, previous_test_business: settings.test_business ?? null, status_unchanged: tenant.status } as any, duration_ms: 0,
      })
      results.push({ handle: target.handle, tenant_hash, outcome: "flagged" })
    } catch (e: any) {
      results.push({ handle: target.handle, outcome: "refused", reason: `error:${String(e?.code ?? e?.name ?? "Error").slice(0, 40)}` })
    }
  }
  // For the owner: qa- handles that still lack the flag after this run (the #65 audit saw one besides qa-sedra-app-1).
  let unflagged: QaFlagsResult["unflagged_qa_handles"]
  try {
    const { rows } = await container.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(`select t.id from foulad_tenant t where t.deleted_at is null and t.handle like 'qa-%' and not ${testTenantFlagSql("t")}`)
    unflagged = { count: rows.length, tenant_hashes: rows.map((r: any) => hashId(r.id)) }
  } catch (e: any) {
    unflagged = { error: String(e?.code ?? e?.name ?? "Error").slice(0, 40) }
  }
  return { results, changed: results.filter((r) => r.outcome === "flagged").length, unflagged_qa_handles: unflagged }
}

export default async function qaBusinessFlags({ container }: { container: MedusaContainer }) {
  const log = container.resolve("logger")
  try {
    const r = await applyQaBusinessFlags(container)
    const line = `[sedra] QA business flags (${APPROVAL}; status never changed; runs once): ${JSON.stringify(r)}`
    if (r.results.some((x) => x.outcome === "refused")) log.warn(line)
    else log.info(line)
  } catch (e: any) {
    log.warn(`[sedra] QA business flags NOT applied: ${String(e?.code ?? e?.name ?? "Error").slice(0, 40)}`)
  }
}
