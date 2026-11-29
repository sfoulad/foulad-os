import crypto from "crypto"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { updateCartWorkflow } from "@medusajs/medusa/core-flows"
import { ADDRESS_MODULE } from "../../../modules/address"
import { TENANT_MODULE } from "../../../modules/tenant"
import { FouladError } from "../errors"
import { getPolicy } from "../onboarding/policy"
import { TenantScope, assertScopedOrder } from "../scope"
import { PUBLIC_API } from "../gateway-runtime"
import { maskPhone } from "../redact"
import { schemaFor } from "./schema"
import { contributeBuildingFromOrder, sedraAddressOf, shareTokenHash, storedDeliveryStatus, toMedusaAddress, validateAddress, type AddressInputT, type SedraAddress } from "./core"

/**
 * Delivery addresses across sales channels: the cart's structured delivery address, checkout enforcement, the
 * immutable order snapshot, merchant access to the delivery location of THEIR orders, directions and secure
 * location sharing. Designed for future Sedra Driver (assignment, tracking, zones, distance pricing, proof of
 * delivery, cash on delivery): the order snapshot carries a "delivery" block those features will fill.
 */
type C = any
const query = (c: C) => c.resolve(ContainerRegistrationKeys.QUERY)

const isPickupMethod = (m: any) => !!m?.shipping_option?.data?.pickup || /-pickup(-|$)/.test(m?.shipping_option?.type?.code ?? "")

/** Sets the cart's delivery address from a structured address or a saved address of the signed-in customer. */
export async function setCartDeliveryAddress(c: C, cartId: string, b: { address?: AddressInputT; address_id?: string }, customerId: string | null) {
  const { data: [cart] } = await query(c).graph({ entity: "cart", fields: ["id", "customer_id", "completed_at", "sales_channel_id"], filters: { id: cartId } })
  if (!cart || cart.completed_at) throw new FouladError("not_found", "Cart not found")
  if (customerId && cart.customer_id && cart.customer_id !== customerId) throw new FouladError("forbidden", "This cart belongs to another account", { reason: "cart_not_yours" })
  let input = b.address
  if (b.address_id) {
    if (!customerId) throw new FouladError("unauthenticated", "Sign in to use a saved address", { reason: "sign_in_required" })
    const [row] = await c.resolve(Modules.CUSTOMER).listCustomerAddresses({ id: b.address_id, customer_id: customerId }, { take: 1 })
    if (!row) throw new FouladError("not_found", "Address not found")
    const sa = sedraAddressOf(row)!
    input = {
      country_code: sa.country_code, recipient_name: sa.recipient_name, phone: sa.phone, area: sa.area, block: sa.block, road: sa.road, building: sa.building, flat: sa.flat, floor: sa.floor,
      instructions: sa.instructions, address_1: sa.address_1, address_2: sa.address_2, city: sa.city, province: sa.province, postal_code: sa.postal_code,
      location: sa.location && sa.location.source !== "legacy" ? { lat: sa.location.lat, lng: sa.location.lng, source: (["pin", "device_gps"].includes(sa.location.source) ? sa.location.source : "pin") as any, confirmed: sa.location.confirmed } : null,
    }
  }
  if (!input) throw new FouladError("invalid_input", "Send an address or a saved address id", { reason: "address_required" })
  // No building-cache contribution here: carts are anonymous and cheap to repeat (see contributeBuildingFromOrder).
  const v = await validateAddress(c, input, "delivery")
  const policy = await getPolicy(c)
  if (!v.ok && policy.delivery_address_enforcement === "enforce") throw new FouladError("invalid_input", "Complete the delivery address", { reason: "delivery_address_incomplete", errors: v.errors, warnings: v.warnings, address: v.address })
  const addr = toMedusaAddress(v.address, { sedra_address_complete: v.ok })
  await updateCartWorkflow(c).run({ input: { id: cartId, shipping_address: addr as any } })
  return { ok: v.ok, errors: v.errors, warnings: v.warnings, address: v.address, resolution: v.resolution, enforcement: policy.delivery_address_enforcement }
}

/** Checkout rule: a delivery (not pickup) to a structured-address country needs a complete structured address. */
export async function deliveryAddressCheck(c: C, cartId: string) {
  const policy = await getPolicy(c)
  if (policy.delivery_address_enforcement === "off") return { ok: true, enforcement: "off" }
  const { data: [cart] } = await query(c).graph({ entity: "cart", fields: ["id", "shipping_address.*", "shipping_methods.shipping_option.data", "shipping_methods.shipping_option.type.code", "shipping_methods.shipping_option_id"], filters: { id: cartId } })
  if (!cart) return { ok: true, enforcement: policy.delivery_address_enforcement }
  const methods = cart.shipping_methods ?? []
  if (!methods.length || methods.every(isPickupMethod)) return { ok: true, enforcement: policy.delivery_address_enforcement, pickup: true }
  if (!cart.shipping_address) return { ok: false, reason: "delivery_address_missing", enforcement: policy.delivery_address_enforcement }
  // Re-derived from the stored fields: the sedra_address_complete flag is client-writable (standard cart update).
  const schema = await schemaFor(c, String(cart.shipping_address.country_code ?? "zz"))
  const st = storedDeliveryStatus(schema, cart.shipping_address)
  return { ok: st.complete, reason: st.reason, enforcement: policy.delivery_address_enforcement, verification: st.address?.verification ?? null }
}

/* ---------------------------------------------------------------- immutable order snapshot */

/** Called once when an order is placed. Never overwritten: later address edits do not change what was ordered. */
export async function snapshotOrderDelivery(c: C, orderId: string) {
  const { data: [o] } = await query(c).graph({ entity: "order", fields: ["id", "metadata", "shipping_address.*", "shipping_methods.name", "shipping_methods.shipping_option_id", "shipping_methods.data"], filters: { id: orderId } })
  if (!o || o.metadata?.sedra_delivery) return null
  const sa = sedraAddressOf(o.shipping_address)
  const snapshot = {
    v: 1, captured_at: new Date().toISOString(), address: sa,
    hash: sa ? crypto.createHash("sha256").update(JSON.stringify(sa)).digest("hex").slice(0, 16) : null,
    method: o.shipping_methods?.[0]?.name ?? null,
    quality: !sa ? "none" : sa.verification,
    // Future Sedra Driver fields (filled by delivery operations, never by the customer).
    delivery: { status: "pending", zone_id: null, driver_id: null, assigned_at: null, distance_m: null, proof: null, cod: null },
  }
  await c.resolve(Modules.ORDER).updateOrders(o.id, { metadata: { ...(o.metadata ?? {}), sedra_delivery: snapshot } })
  // One building-cache contribution per placed order (best effort; never blocks the snapshot).
  await contributeBuildingFromOrder(c, sa).catch(() => null)
  return snapshot
}

const directions = (lat: number, lng: number) => ({
  google_maps: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
  apple_maps: `https://maps.apple.com/?daddr=${lat},${lng}`,
  waze: `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`,
  geo_uri: `geo:${lat},${lng}`,
})

function deliveryView(sa: SedraAddress | null, opts: { contact: boolean }) {
  if (!sa) return null
  return {
    recipient_name: sa.recipient_name, phone: opts.contact ? sa.phone : maskPhone(sa.phone),
    country_code: sa.country_code, area: sa.area, region: sa.region, block: sa.block, road: sa.road, building: sa.building, flat: sa.flat, floor: sa.floor, instructions: sa.instructions,
    address_1: sa.address_1, address_2: sa.address_2, city: sa.city, postal_code: sa.postal_code, address_text: sa.address_text,
    location: sa.location ? { lat: sa.location.lat, lng: sa.location.lng, accuracy_m: sa.location.accuracy_m, source: sa.location.source, confirmed: sa.location.confirmed } : null,
    verification: sa.verification, directions: sa.location ? directions(sa.location.lat, sa.location.lng) : null,
  }
}

/** Delivery location of one of the business's own orders (tenant-isolated; snapshot when present, else live). */
export async function orderDeliveryLocation(c: C, ctx: { tenantId: string; vendorId?: string | null; actor: any }, orderId: string) {
  await assertScopedOrder({ container: c, tenantId: ctx.tenantId, vendorId: ctx.vendorId ?? null }, orderId)
  const { data: [o] } = await query(c).graph({ entity: "order", fields: ["id", "display_id", "metadata", "shipping_address.*", "shipping_methods.name"], filters: { id: orderId } })
  if (!o) throw new FouladError("not_found", "Order not found")
  const snap = o.metadata?.sedra_delivery
  const sa: SedraAddress | null = snap?.address ?? sedraAddressOf(o.shipping_address)
  const people = ctx.actor?.type === "user"
  return {
    order_id: o.id, display_id: o.display_id, method: snap?.method ?? o.shipping_methods?.[0]?.name ?? null,
    snapshot: snap ? { captured_at: snap.captured_at, hash: snap.hash, immutable: true } : { captured_at: null, hash: null, immutable: false, note: "Order placed before delivery snapshots; showing the stored order address." },
    delivery_address: deliveryView(sa, { contact: people }),
    delivery: snap?.delivery ?? null,
  }
}

/* ---------------------------------------------------------------- secure location sharing */

/** Scope of a location-share call: the business, and the marketplace vendor when the person is vendor-scoped. */
export type ShareScope = { tenantId: string; vendorId?: string | null }

export async function createLocationShare(c: C, actor: any, scope: ShareScope, orderId: string, b: { hours?: number; include_contact?: boolean }) {
  if (actor.type !== "user") throw new FouladError("forbidden", "Location links are created by a person in the Sedra app", { reason: "human_only" })
  const tenantId = scope.tenantId, vendorId = scope.vendorId ?? null
  await assertScopedOrder({ container: c, tenantId, vendorId }, orderId)
  const loc = await orderDeliveryLocation(c, { tenantId, vendorId, actor }, orderId)
  if (!loc.delivery_address?.location) throw new FouladError("conflict", "This order has no map location to share", { reason: "no_location" })
  const token = `sdr_loc_${crypto.randomBytes(24).toString("base64url")}`
  const hours = Math.min(Math.max(b.hours ?? 24, 1), 72)
  const row = await c.resolve(ADDRESS_MODULE).createLocationShares({ token_hash: shareTokenHash(token), tenant_id: tenantId, order_id: orderId, include_contact: !!b.include_contact, created_by: actor.id, expires_at: new Date(Date.now() + hours * 3600e3) })
  return { id: row.id, url: `${PUBLIC_API()}/sedra/sites/location/${token}`, expires_at: row.expires_at, include_contact: row.include_contact }
}

export async function revokeLocationShare(c: C, scope: ShareScope, orderId: string, shareId: string) {
  await assertScopedOrder({ container: c, tenantId: scope.tenantId, vendorId: scope.vendorId ?? null }, orderId)
  const s = c.resolve(ADDRESS_MODULE)
  const [row] = await s.listLocationShares({ id: shareId, tenant_id: scope.tenantId, order_id: orderId }, { take: 1 })
  if (!row) throw new FouladError("not_found", "Link not found")
  await s.updateLocationShares({ id: row.id, revoked_at: new Date() })
  return { id: row.id, revoked: true }
}

export async function listLocationShares(c: C, scope: ShareScope, orderId: string) {
  await assertScopedOrder({ container: c, tenantId: scope.tenantId, vendorId: scope.vendorId ?? null }, orderId)
  const rows = await c.resolve(ADDRESS_MODULE).listLocationShares({ tenant_id: scope.tenantId, order_id: orderId }, { take: 50, order: { created_at: "DESC" } })
  return rows.map((r: any) => ({ id: r.id, expires_at: r.expires_at, revoked_at: r.revoked_at, include_contact: r.include_contact, views: r.views, last_viewed_at: r.last_viewed_at, created_at: r.created_at }))
}

/** Public view behind a share link: only what a courier needs; contact only when the business chose to share it. */
export async function sharedLocation(c: C, token: string) {
  const s = c.resolve(ADDRESS_MODULE)
  const [row] = await s.listLocationShares({ token_hash: shareTokenHash(String(token ?? "")) }, { take: 1 })
  if (!row || row.revoked_at || new Date(row.expires_at).getTime() < Date.now()) throw new FouladError("not_found", "This location link has expired")
  await s.updateLocationShares({ id: row.id, views: row.views + 1, last_viewed_at: new Date() })
  const loc = await orderDeliveryLocation(c, { tenantId: row.tenant_id, actor: { type: row.include_contact ? "user" : "share" } }, row.order_id)
  const t = await c.resolve(TENANT_MODULE).retrieveTenant(row.tenant_id).catch(() => null)
  const d = loc.delivery_address!
  return {
    business: t?.name ?? null, order: loc.display_id, expires_at: row.expires_at,
    destination: { recipient_name: row.include_contact ? d.recipient_name : (d.recipient_name ?? "").split(" ")[0] || null, phone: row.include_contact ? d.phone : null, address_text: d.address_text, block: d.block, road: d.road, building: d.building, flat: d.flat, floor: d.floor, area: d.area, instructions: d.instructions, location: d.location, directions: d.directions },
  }
}

export { TenantScope }
