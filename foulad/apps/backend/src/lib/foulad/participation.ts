import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { linkProductsToSalesChannelWorkflow, linkSalesChannelsToStockLocationWorkflow } from "@medusajs/medusa/core-flows"
import { MARKETPLACE_MODULE } from "../../modules/marketplace"
import { TENANT_MODULE } from "../../modules/tenant"
import { BOOKING_MODULE } from "../../modules/booking"
import { DEVICE_MODULE } from "../../modules/device"
import { FouladError } from "./errors"
import { hasRole, vendorScopeIn, type Actor } from "./authz"
import { TenantScope, vendorOfProduct } from "./scope"
import { activeModules, entitlementsOf } from "./business-modules"
import { resolveTenant } from "./pipeline"
import { isTestBusiness } from "./test-business"

/**
 * Marketplace participation: an independent business sells selected products and services in a marketplace
 * without duplicating them. Products join the marketplace's sales channel (same product, same inventory items);
 * the business's stock locations serve that channel, so stock is shared and Medusa reservations prevent
 * overselling across channels. Services book against the business's own staff and resources, so the booking
 * engine's double-booking protection covers both channels. Customers who buy in the marketplace belong to the
 * marketplace; the business sees its order shares, never the marketplace's customer list.
 */
type C = any

/** The marketplace tenant's storefront sales channel (not device channels). */
export async function storefrontChannelOf(c: C, tenantId: string) {
  // The storefront channel is the business's channel that is not a vending machine's own channel.
  const ids = await TenantScope.salesChannelIds(c, tenantId)
  const deviceChannels = new Set((await c.resolve(DEVICE_MODULE).listDevices({ tenant_id: tenantId }, { take: 1000 })).map((d: any) => d.sales_channel_id))
  const { data } = await c.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "sales_channel", fields: ["id", "created_at"], filters: { id: ids.filter((i: string) => !deviceChannels.has(i)) } })
  const sc = (data as any[]).sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))[0]
  if (!sc) throw new FouladError("conflict", "Marketplace has no storefront sales channel")
  return sc.id as string
}

const isOperator = (actor: Actor, marketplaceTenantId: string) => actor.platformAdmin || (hasRole(actor, marketplaceTenantId, "manager") && !vendorScopeIn(actor, marketplaceTenantId))
const isMerchantOwner = (actor: Actor, merchantTenantId: string) => actor.platformAdmin || (hasRole(actor, merchantTenantId, "owner") && !vendorScopeIn(actor, merchantTenantId))

export async function applyToMarketplace(c: C, actor: Actor, merchantTenantId: string, marketplaceRef: string, note?: string) {
  if (!isMerchantOwner(actor, merchantTenantId)) throw new FouladError("tenant_forbidden", "Only the business owner can apply")
  const mkt = await resolveTenant(c, marketplaceRef)
  if (!mkt || mkt.mode !== "marketplace" || mkt.status !== "active") throw new FouladError("not_found", "Marketplace not found")
  if (mkt.id === merchantTenantId) throw new FouladError("invalid_input", "A marketplace cannot join itself")
  if (mkt.settings?.accepting_vendors === false) throw new FouladError("conflict", "This marketplace is not accepting new businesses")
  // Test and real businesses never mix: a QA business joins only test marketplaces, and the other way round.
  const merchant = await c.resolve(TENANT_MODULE).retrieveTenant(merchantTenantId)
  if (isTestBusiness(merchant) !== isTestBusiness(mkt)) throw new FouladError("conflict", isTestBusiness(merchant) ? "A test business can only join a test marketplace" : "This marketplace is for internal testing only", { reason: "test_business_mismatch" })
  const ent = await entitlementsOf(c, merchantTenantId)
  if (ent.features.marketplace_participation !== true) throw new FouladError("forbidden", "Marketplace participation is not included in this business's plan", { feature: "marketplace_participation" })
  const svc = c.resolve(MARKETPLACE_MODULE)
  const [existing] = await svc.listMarketplaceParticipations({ marketplace_tenant_id: mkt.id, merchant_tenant_id: merchantTenantId }, { take: 1 })
  if (existing && ["pending", "approved", "suspended"].includes(existing.status)) throw new FouladError("conflict", `Already ${existing.status}`, { participation_id: existing.id })
  const row = existing
    ? await svc.updateMarketplaceParticipations({ id: existing.id, status: "pending", note: note ?? null, requested_by: `${actor.type}:${actor.id}`, decided_by: null, decided_at: null })
    : await svc.createMarketplaceParticipations({ marketplace_tenant_id: mkt.id, merchant_tenant_id: merchantTenantId, status: "pending", note: note ?? null, requested_by: `${actor.type}:${actor.id}` })
  return row
}

export async function decideParticipation(c: C, actor: Actor, participationId: string, d: { approve: boolean; commission_rate?: number; note?: string }) {
  const svc = c.resolve(MARKETPLACE_MODULE)
  const [p] = await svc.listMarketplaceParticipations({ id: participationId }, { take: 1 })
  if (!p) throw new FouladError("not_found", "Participation not found")
  if (!isOperator(actor, p.marketplace_tenant_id)) throw new FouladError("tenant_forbidden", "Only the marketplace operator can decide")
  if (p.status !== "pending") throw new FouladError("conflict", `Participation is ${p.status}`)
  const decided = { decided_by: `${actor.type}:${actor.id}`, decided_at: new Date(), note: d.note ?? p.note }
  if (!d.approve) return svc.updateMarketplaceParticipations({ id: p.id, status: "rejected", ...decided })
  const merchant = await c.resolve(TENANT_MODULE).retrieveTenant(p.merchant_tenant_id)
  // Checked again at approval: either side may have been marked a test business since the application.
  const marketplace = await c.resolve(TENANT_MODULE).retrieveTenant(p.marketplace_tenant_id)
  if (isTestBusiness(merchant) !== isTestBusiness(marketplace)) throw new FouladError("conflict", isTestBusiness(merchant) ? "A test business can only join a test marketplace" : "This marketplace is for internal testing only", { reason: "test_business_mismatch" })
  const rate = d.commission_rate ?? 10
  let vendorId = p.vendor_id
  if (!vendorId) {
    const [taken] = await svc.listVendors({ tenant_id: p.marketplace_tenant_id, handle: merchant.handle }, { take: 1 })
    const vendor = taken ?? (await svc.createVendors({ tenant_id: p.marketplace_tenant_id, handle: merchant.handle, name: merchant.name, commission_rate: rate, status: "active", metadata: { merchant_tenant_id: merchant.id, kind: "independent_business" } }))
    if (taken && taken.metadata?.merchant_tenant_id !== merchant.id) throw new FouladError("conflict", "A vendor with this handle already exists in the marketplace")
    vendorId = vendor.id
  } else {
    await svc.updateVendors({ id: vendorId, status: "active", commission_rate: rate })
  }
  // Serve the marketplace channel from the business's own stock locations (shared inventory, no duplicates).
  const channel = await storefrontChannelOf(c, p.marketplace_tenant_id)
  for (const loc of await TenantScope.stockLocationIds(c, merchant.id)) {
    await linkSalesChannelsToStockLocationWorkflow(c).run({ input: { id: loc, add: [channel] } })
  }
  return svc.updateMarketplaceParticipations({ id: p.id, status: "approved", vendor_id: vendorId, commission_rate: rate, ...decided })
}

export async function setParticipationStatus(c: C, actor: Actor, participationId: string, status: "withdrawn" | "suspended") {
  const svc = c.resolve(MARKETPLACE_MODULE)
  const [p] = await svc.listMarketplaceParticipations({ id: participationId }, { take: 1 })
  if (!p) throw new FouladError("not_found", "Participation not found")
  if (status === "withdrawn" && !isMerchantOwner(actor, p.merchant_tenant_id)) throw new FouladError("tenant_forbidden", "Only the business owner can withdraw")
  if (status === "suspended" && !isOperator(actor, p.marketplace_tenant_id)) throw new FouladError("tenant_forbidden", "Only the marketplace operator can suspend")
  // Unpublish everything; records (listings, past order shares) stay.
  const listings = await svc.listMarketplaceListings({ participation_id: p.id, status: "published" }, { take: 5000 })
  for (const l of listings) await unpublishEffects(c, l)
  if (listings.length) await svc.updateMarketplaceListings(listings.map((l: any) => ({ id: l.id, status: "unpublished" })))
  if (p.vendor_id) await svc.updateVendors({ id: p.vendor_id, status: "suspended" })
  return svc.updateMarketplaceParticipations({ id: p.id, status, decided_by: `${actor.type}:${actor.id}`, decided_at: new Date() })
}

async function assertOwnedItem(c: C, merchantTenantId: string, kind: "product" | "service", itemId: string) {
  if (kind === "product") {
    if (!(await TenantScope.productIds(c, merchantTenantId)).includes(itemId)) throw new FouladError("not_found", "Product not found")
    if (!(await activeModules(c, merchantTenantId)).has("commerce.physical")) throw new FouladError("forbidden", "The Physical products module is not active", { module: "commerce.physical" })
  } else {
    const [s] = await c.resolve(BOOKING_MODULE).listBookingServices({ id: itemId, tenant_id: merchantTenantId }, { take: 1 })
    if (!s) throw new FouladError("not_found", "Service not found")
    if (!(await activeModules(c, merchantTenantId)).has("reservations")) throw new FouladError("forbidden", "The reservations module is not active", { module: "reservations" })
  }
}

export async function submitListing(c: C, actor: Actor, merchantTenantId: string, participationId: string, kind: "product" | "service", itemId: string) {
  if (!actor.platformAdmin && !(hasRole(actor, merchantTenantId, "manager") && !vendorScopeIn(actor, merchantTenantId))) throw new FouladError("tenant_forbidden", "Managers or owners only")
  const svc = c.resolve(MARKETPLACE_MODULE)
  const [p] = await svc.listMarketplaceParticipations({ id: participationId, merchant_tenant_id: merchantTenantId }, { take: 1 })
  if (!p || p.status !== "approved") throw new FouladError("conflict", "The business is not an approved participant of this marketplace")
  await assertOwnedItem(c, merchantTenantId, kind, itemId)
  const [existing] = await svc.listMarketplaceListings({ participation_id: p.id, kind, item_id: itemId }, { take: 1 })
  if (existing && ["pending_review", "published"].includes(existing.status)) return existing
  return existing
    ? svc.updateMarketplaceListings({ id: existing.id, status: "pending_review", note: null, decided_by: null, decided_at: null })
    : svc.createMarketplaceListings({ participation_id: p.id, marketplace_tenant_id: p.marketplace_tenant_id, merchant_tenant_id: merchantTenantId, kind, item_id: itemId, status: "pending_review" })
}

async function publishEffects(c: C, l: any, vendorId: string) {
  if (l.kind === "product") {
    const link = c.resolve(ContainerRegistrationKeys.LINK)
    const current = await vendorOfProduct(c, l.item_id)
    if (current && current !== vendorId) throw new FouladError("conflict", "Product already belongs to another marketplace vendor")
    if (!current) await link.create({ [MARKETPLACE_MODULE]: { foulad_vendor_id: vendorId }, [Modules.PRODUCT]: { product_id: l.item_id } })
    await linkProductsToSalesChannelWorkflow(c).run({ input: { id: await storefrontChannelOf(c, l.marketplace_tenant_id), add: [l.item_id] } })
  }
  // Services: discovery reads published listings; availability stays the business's own (no copy).
}

async function unpublishEffects(c: C, l: any) {
  if (l.kind === "product") {
    await linkProductsToSalesChannelWorkflow(c).run({ input: { id: await storefrontChannelOf(c, l.marketplace_tenant_id), remove: [l.item_id] } })
  }
}

export async function moderateListing(c: C, actor: Actor, listingId: string, d: { approve: boolean; note?: string }) {
  const svc = c.resolve(MARKETPLACE_MODULE)
  const [l] = await svc.listMarketplaceListings({ id: listingId }, { take: 1 })
  if (!l) throw new FouladError("not_found", "Listing not found")
  if (!isOperator(actor, l.marketplace_tenant_id)) throw new FouladError("tenant_forbidden", "Only the marketplace operator can moderate")
  if (l.status !== "pending_review") throw new FouladError("conflict", `Listing is ${l.status}`)
  const [p] = await svc.listMarketplaceParticipations({ id: l.participation_id }, { take: 1 })
  if (p?.status !== "approved") throw new FouladError("conflict", "Participation is not approved")
  if (d.approve) await publishEffects(c, l, p.vendor_id)
  return svc.updateMarketplaceListings({ id: l.id, status: d.approve ? "published" : "rejected", note: d.note ?? null, decided_by: `${actor.type}:${actor.id}`, decided_at: new Date() })
}

export async function unpublishListing(c: C, actor: Actor, listingId: string) {
  const svc = c.resolve(MARKETPLACE_MODULE)
  const [l] = await svc.listMarketplaceListings({ id: listingId }, { take: 1 })
  if (!l) throw new FouladError("not_found", "Listing not found")
  if (!isOperator(actor, l.marketplace_tenant_id) && !(actor.platformAdmin || (hasRole(actor, l.merchant_tenant_id, "manager") && !vendorScopeIn(actor, l.merchant_tenant_id)))) throw new FouladError("tenant_forbidden", "Not allowed")
  if (l.status === "published") await unpublishEffects(c, l)
  return svc.updateMarketplaceListings({ id: l.id, status: "unpublished" })
}

/** Services published to a marketplace (for the marketplace's public booking endpoints). */
export async function publishedServices(c: C, marketplaceTenantId: string) {
  const rows = await c.resolve(MARKETPLACE_MODULE).listMarketplaceListings({ marketplace_tenant_id: marketplaceTenantId, kind: "service", status: "published" }, { take: 5000 })
  return rows.map((l: any) => ({ service_id: l.item_id, merchant_tenant_id: l.merchant_tenant_id }))
}

/** Merchant view: sales by channel (own website and devices vs marketplace shares vs bookings). Decimal strings. */
export async function salesByChannel(c: C, merchantTenantId: string, from: Date, to: Date) {
  const knex = c.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const own = (await knex.raw(
    `select sc.id as sales_channel_id, sc.name, o.currency_code, count(*)::int as orders,
            sum(coalesce((s.totals->'raw_current_order_total'->>'value')::numeric, 0))::text as gross
       from "order" o
       join (select distinct on (order_id) order_id, totals from order_summary where deleted_at is null order by order_id, version desc) s on s.order_id = o.id
       join foulad_tenant_foulad_tenant_sales_channel_sales_channel l on l.sales_channel_id = o.sales_channel_id and l.deleted_at is null and l.foulad_tenant_id = ?
       join sales_channel sc on sc.id = o.sales_channel_id
      where o.deleted_at is null and o.is_draft_order = false and o.status <> 'canceled' and o.created_at >= ? and o.created_at < ?
      group by 1, 2, 3`, [merchantTenantId, from, to])).rows
  const marketplace = (await knex.raw(
    `select p.marketplace_tenant_id, t.name as marketplace, v.currency_code, count(*)::int as order_shares,
            sum((v.raw_subtotal->>'value')::numeric)::text as sales, sum((v.raw_commission->>'value')::numeric)::text as commission,
            sum((v.raw_payout->>'value')::numeric)::text as payable_to_you
       from foulad_vendor_order v
       join foulad_marketplace_participation p on p.vendor_id = v.vendor_id and p.merchant_tenant_id = ? and p.deleted_at is null
       join foulad_tenant t on t.id = p.marketplace_tenant_id
      where v.deleted_at is null and v.status <> 'canceled' and v.created_at >= ? and v.created_at < ?
      group by 1, 2, 3`, [merchantTenantId, from, to])).rows
  const bookings = (await knex.raw(
    `select channel, currency_code, count(*)::int as bookings, coalesce(sum(price) filter (where status = 'completed'), 0)::text as completed_value
       from foulad_booking where tenant_id = ? and deleted_at is null and status not in ('expired','rescheduled') and starts_at >= ? and starts_at < ?
      group by 1, 2`, [merchantTenantId, from, to])).rows
  return { period: { from: from.toISOString(), to: to.toISOString() }, own_channels: own, marketplaces: marketplace, bookings_by_channel: bookings, note: "Marketplace payouts are reported, not transferred." }
}

/**
 * Test and real businesses never share a marketplace. Before a business is marked a test business, every open
 * participation (pending, approved, suspended) with a real counterparty must be ended first, so its products and
 * orders never stay listed in a real marketplace (and real vendors never stay in a test one).
 */
export async function assertNoRealParticipations(c: C, tenantId: string) {
  const svc = c.resolve(MARKETPLACE_MODULE)
  const open = ["pending", "approved", "suspended"]
  const rows = [
    ...(await svc.listMarketplaceParticipations({ merchant_tenant_id: tenantId, status: open }, { take: 1000 })),
    ...(await svc.listMarketplaceParticipations({ marketplace_tenant_id: tenantId, status: open }, { take: 1000 })),
  ]
  const others = [...new Set(rows.map((p: any) => (p.merchant_tenant_id === tenantId ? p.marketplace_tenant_id : p.merchant_tenant_id)))]
  if (!others.length) return
  const tenants = await c.resolve(TENANT_MODULE).listTenants({ id: others }, { take: others.length })
  const real = tenants.filter((t: any) => !isTestBusiness(t))
  if (real.length) throw new FouladError("conflict", "End this business's marketplace participations with real businesses before marking it a test business", { reason: "test_business_mismatch", real_counterparties: real.map((t: any) => t.handle) })
}

/**
 * READ-ONLY audit: open participations (pending, approved, suspended) that mix test and real businesses, i.e. a test
 * business (qa- handle or test_business flag) in a real marketplace, or a real business in a test marketplace.
 * These existed if a business was marked test after joining, before the checks above. Changes nothing; reports
 * ids, handles and statuses only.
 */
export async function mixedParticipations(c: C) {
  const rows = await c.resolve(MARKETPLACE_MODULE).listMarketplaceParticipations({ status: ["pending", "approved", "suspended"] }, { take: 10000 })
  const ids = [...new Set(rows.flatMap((p: any) => [p.marketplace_tenant_id, p.merchant_tenant_id]))]
  const tenants = ids.length ? await c.resolve(TENANT_MODULE).listTenants({ id: ids }, { take: ids.length }) : []
  const byId = new Map<string, any>(tenants.map((t: any) => [t.id, t]))
  const mixed = rows
    .filter((p: any) => byId.has(p.merchant_tenant_id) && byId.has(p.marketplace_tenant_id) && isTestBusiness(byId.get(p.merchant_tenant_id)) !== isTestBusiness(byId.get(p.marketplace_tenant_id)))
    .map((p: any) => ({
      participation_id: p.id, status: p.status,
      merchant: byId.get(p.merchant_tenant_id).handle, merchant_is_test: isTestBusiness(byId.get(p.merchant_tenant_id)),
      marketplace: byId.get(p.marketplace_tenant_id).handle, marketplace_is_test: isTestBusiness(byId.get(p.marketplace_tenant_id)),
    }))
  return { checked: rows.length, mixed }
}
