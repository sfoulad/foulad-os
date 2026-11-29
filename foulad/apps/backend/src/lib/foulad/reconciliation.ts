import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { gatewayOf } from "./gateways"
import { accountById, credentialsOf, lastReturn } from "./gateway-runtime"

/**
 * Payment reconciliation: compares what Sedra recorded for each gateway payment of a business with what the
 * provider reports now (status, captured and refunded amounts). Read-only; it never changes a payment.
 */
type C = any
const near = (a: number, b: number) => Math.abs(a - b) < 0.0005

export async function reconcile(c: C, tenantId: string, o: { from: Date; to: Date; limit: number }) {
  const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `select p.id, p.provider_id, p.amount::text as amount, p.currency_code, p.data, p.created_at, p.canceled_at,
            coalesce((select sum(x.amount) from capture x where x.payment_id = p.id and x.deleted_at is null), 0)::text as captured,
            coalesce((select sum(r.amount) from refund r where r.payment_id = p.id and r.deleted_at is null and r.status <> 'failed'), 0)::text as refunded
       from payment p
      where p.deleted_at is null and p.provider_id like 'pp\\_%\\_sedra' escape '\\' and p.provider_id <> 'pp_sedra_sandbox'
        and p.data->>'tenant_id' = ? and p.created_at >= ? and p.created_at < ?
      order by p.created_at desc limit ?`, [tenantId, o.from.toISOString(), o.to.toISOString(), o.limit])
  const items: any[] = []
  for (const r of rows) {
    const d = r.data ?? {}
    const sedra = { captured: Number(r.captured), refunded: Number(r.refunded), canceled: !!r.canceled_at }
    const base = { payment_id: r.id, provider_id: r.provider_id, gateway: d.gateway ?? null, mode: d.mode ?? null, provider_ref: d.provider_ref ?? null, currency_code: r.currency_code, amount: Number(r.amount), created_at: r.created_at, sedra }
    const gw = gatewayOf(d.gateway)
    if (!gw || !d.account_id || !d.provider_ref) { items.push({ ...base, result: "not_checkable" }); continue }
    try {
      const a = await accountById(c, d.account_id)
      const s = await gw.fetchStatus(credentialsOf(a), a.mode, d.provider_ref, { reference: d.reference, returned: await lastReturn(c, tenantId, a.id, d.reference), extra: d })
      const provider = { status: s.status, captured: s.captured ?? 0, refunded: s.refunded ?? 0, raw_status: s.raw_status ?? null }
      const match = near(provider.captured, sedra.captured) && near(provider.refunded, sedra.refunded)
      items.push({ ...base, provider, result: match ? "matched" : "mismatch" })
    } catch (e: any) {
      items.push({ ...base, result: "provider_unavailable", error: String(e?.message ?? e).slice(0, 200) })
    }
  }
  const count = (k: string) => items.filter((i) => i.result === k).length
  return {
    period: { from: o.from.toISOString(), to: o.to.toISOString() },
    description: "Each gateway payment compared with the provider's own records. Merchant money; never Sedra revenue. Sandbox payments are test data.",
    summary: { checked: items.length, matched: count("matched"), mismatched: count("mismatch"), provider_unavailable: count("provider_unavailable"), not_checkable: count("not_checkable") },
    items,
  }
}
