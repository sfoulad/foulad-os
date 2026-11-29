import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows"
import { MARKETPLACE_MODULE } from "../../modules/marketplace"
import { TENANT_MODULE } from "../../modules/tenant"
import { APP_ACCESS_MODULE } from "../../modules/app-access"
import { TenantScope, vendorProductIds } from "./scope"
import { SANDBOX } from "./order-queries"
import { FouladError } from "./errors"

/**
 * Removes sample and test vendors from a marketplace (owner-approved for the Sedra Marketplace, 2026-11-29).
 * A vendor qualifies only if it has NO production order share and every person on it uses a demonstration
 * or test address (.demo, example.com, foulad-os.test, sedra.invalid) or there is nobody. Vendors, their
 * products and listings are soft-deleted (recoverable); vendor seats and pending vendor invitations go.
 * Orders and vendor order shares are kept as sandbox history so references stay intact. dry_run lists all.
 */
const DEMO_EMAIL = /(\.demo|@example\.com|@foulad-os\.test|\.invalid)$/i
type C = any

export async function removeDemoVendors(c: C, marketplaceTenantId: string, o: { dryRun: boolean }) {
  const mk = c.resolve(MARKETPLACE_MODULE)
  const tenants = c.resolve(TENANT_MODULE)
  const vendors = await mk.listVendors({ tenant_id: marketplaceTenantId }, { take: 1000 })
  const members = await tenants.listTenantMembers({ tenant_id: marketplaceTenantId, actor_type: "user" }, { take: 10000 })
  const users = members.length ? await c.resolve(Modules.USER).listUsers({ id: [...new Set(members.map((m: any) => m.actor_id))] }, { take: 10000 }) : []
  const emailOf = new Map(users.map((u: any) => [u.id, String(u.email ?? "")]))
  const { rows: prodShares } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `select v.vendor_id, count(*) as n from foulad_vendor_order v join "order" o on o.id = v.order_id
      where v.deleted_at is null and v.tenant_id = ? and not ${SANDBOX} group by v.vendor_id`, [marketplaceTenantId])
  const production = new Map(prodShares.map((r: any) => [r.vendor_id, Number(r.n)]))
  // Only products the marketplace itself owns are deleted; products shared in by an independent business stay
  // with that business (the vendor link is dismissed).
  const ownProducts = new Set(await TenantScope.productIds(c, marketplaceTenantId))
  const plan: any[] = []
  const kept: any[] = []
  for (const v of vendors) {
    const seats = members.filter((m: any) => m.vendor_id === v.id)
    const emails = seats.map((m: any) => emailOf.get(m.actor_id) ?? "")
    const reason = production.get(v.id) ? "has production orders" : emails.some((e) => !DEMO_EMAIL.test(e)) ? "has a real person" : null
    const products = await vendorProductIds(c, v.id)
    const own = products.filter((id) => ownProducts.has(id))
    const shared = products.filter((id) => !ownProducts.has(id))
    const row = { vendor_id: v.id, handle: v.handle, name: v.name, status: v.status, seats: seats.length, products: own.length, shared_products_unlinked: shared.length }
    if (reason) kept.push({ ...row, kept_because: reason })
    else plan.push({ ...row, product_ids: own, shared_ids: shared, seat_ids: seats.map((m: any) => m.id) })
  }
  if (o.dryRun) return { dry_run: true, will_remove: plan.map(({ product_ids: _p, seat_ids: _s, shared_ids: _x, ...r }) => r), kept }
  for (const v of plan) {
    if (v.product_ids.length) {
      const { data: vars } = await c.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "variant", fields: ["inventory_items.inventory_item_id"], filters: { product_id: v.product_ids } })
      const itemIds = vars.flatMap((x: any) => (x.inventory_items ?? []).map((i: any) => i.inventory_item_id)).filter(Boolean)
      if (itemIds.length) {
        const inv = c.resolve(Modules.INVENTORY)
        const res = await inv.listReservationItems({ inventory_item_id: itemIds }, { take: 100000, select: ["id"] })
        if (res.length) await inv.deleteReservationItems(res.map((r: any) => r.id))
      }
      await deleteProductsWorkflow(c).run({ input: { ids: v.product_ids } })
    }
    if (v.shared_ids.length) await c.resolve(ContainerRegistrationKeys.LINK).dismiss(v.shared_ids.map((id: string) => ({ [MARKETPLACE_MODULE]: { foulad_vendor_id: v.vendor_id }, [Modules.PRODUCT]: { product_id: id } })))
    if (v.seat_ids.length) await tenants.deleteTenantMembers(v.seat_ids)
  }
  const ids = plan.map((v) => v.vendor_id)
  if (ids.length) {
    const invites = await c.resolve(APP_ACCESS_MODULE).listInvitations({ tenant_id: marketplaceTenantId, vendor_id: ids, status: "pending" }, { take: 1000 })
    if (invites.length) await c.resolve(APP_ACCESS_MODULE).updateInvitations(invites.map((i: any) => ({ id: i.id, status: "revoked" })))
    const listings = await mk.listMarketplaceListings({ marketplace_tenant_id: marketplaceTenantId, status: { $in: ["pending_review", "published"] } }, { take: 10000 })
    const vendorParticipations = await mk.listMarketplaceParticipations({ marketplace_tenant_id: marketplaceTenantId, vendor_id: ids }, { take: 1000 })
    const pIds = new Set(vendorParticipations.map((p: any) => p.id))
    const affected = listings.filter((l: any) => pIds.has(l.participation_id))
    if (affected.length) await mk.updateMarketplaceListings(affected.map((l: any) => ({ id: l.id, status: "unpublished" })))
    const open = vendorParticipations.filter((p: any) => ["pending", "approved", "suspended"].includes(p.status))
    if (open.length) await mk.updateMarketplaceParticipations(open.map((p: any) => ({ id: p.id, status: "withdrawn" })))
    await mk.softDeleteVendors(ids)
  }
  if (!plan.length && !kept.length) throw new FouladError("not_found", "This marketplace has no vendors")
  return { dry_run: false, removed: plan.map(({ product_ids: _p, seat_ids: _s, shared_ids: _x, ...r }) => r), kept }
}
