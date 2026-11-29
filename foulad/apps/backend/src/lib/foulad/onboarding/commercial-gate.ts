import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MARKETPLACE_MODULE } from "../../../modules/marketplace"
import { TenantScope } from "../scope"
import { assertCanTransact } from "./verification"

/**
 * Server-side commercial lock for every sales channel (own website, marketplace, API, MCP, POS, devices): a
 * business that may not take new transactions cannot complete checkout, start payments or create orders. For a
 * marketplace cart, the marketplace AND every merchant whose listed products are in the cart must be allowed.
 */
type C = any

export async function tenantsOfCart(c: C, cartId: string) {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [cart] } = await query.graph({ entity: "cart", fields: ["id", "sales_channel_id", "items.product_id"], filters: { id: cartId } })
  if (!cart) return []
  const owner = await TenantScope.tenantOfSalesChannel(c, cart.sales_channel_id)
  if (!owner) return []
  const ids = new Set<string>([owner])
  const productIds = [...new Set((cart.items ?? []).map((i: any) => i.product_id).filter(Boolean))]
  if (productIds.length) {
    const listings = await c.resolve(MARKETPLACE_MODULE).listMarketplaceListings({ marketplace_tenant_id: owner, kind: "product", item_id: productIds }, { take: 500 }).catch(() => [])
    for (const l of listings) ids.add(l.merchant_tenant_id)
  }
  return [...ids]
}

export async function assertCartCommercial(c: C, cartId: string, channel: string) {
  for (const t of await tenantsOfCart(c, cartId)) await assertCanTransact(c, t, channel)
}

export async function cartOfPaymentCollection(c: C, paymentCollectionId: string) {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "cart_payment_collection", fields: ["cart_id"], filters: { payment_collection_id: paymentCollectionId } }).catch(() => ({ data: [] }))
  return (data as any[])[0]?.cart_id ?? null
}

/**
 * Authorized QA: a preview "test checkout" on an unverified business may complete only when every payment session
 * uses a sandbox provider (no real money). The client-set marker alone never unlocks anything.
 */
export async function isSandboxTestCart(c: C, cartId: string) {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [cart] } = await query.graph({ entity: "cart", fields: ["metadata", "payment_collection.payment_sessions.provider_id"], filters: { id: cartId } })
  if (cart?.metadata?.sedra_test_checkout !== true) return false
  const sessions = cart.payment_collection?.payment_sessions ?? []
  return sessions.length > 0 && sessions.every((s: any) => /sandbox/.test(String(s.provider_id)))
}
