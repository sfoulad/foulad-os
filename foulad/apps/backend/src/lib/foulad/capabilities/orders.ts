import { z } from "zod"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createOrderFulfillmentWorkflow, getOrdersListWorkflow, refundPaymentWorkflow } from "@medusajs/medusa/core-flows"
import { defineCapability } from "../registry"
import { TenantScope, assertScopedOrder, vendorOrderShares } from "../scope"
import { FouladError } from "../errors"
import { maskEmail, maskPhone } from "../redact"

const ORDER_FIELDS = [
  "id", "display_id", "status", "payment_status", "fulfillment_status", "created_at", "currency_code", "email",
  "total", "subtotal", "shipping_total", "tax_total", "discount_total", "sales_channel_id", "customer_id",
  "items.id", "items.title", "items.variant_id", "items.variant_sku", "items.quantity", "items.unit_price",
  "shipping_address.city", "shipping_address.country_code",
]

export function orderView(o: any) {
  return {
    id: o.id, display_id: o.display_id, status: o.status, payment_status: o.payment_status, fulfillment_status: o.fulfillment_status,
    created_at: o.created_at, currency_code: o.currency_code, customer_email: maskEmail(o.email), customer_id: o.customer_id,
    total: Number(o.total ?? 0), subtotal: Number(o.subtotal ?? 0), shipping_total: Number(o.shipping_total ?? 0), discount_total: Number(o.discount_total ?? 0),
    ...(o.vendor_share ? { vendor_share: o.vendor_share } : {}),
    items: (o.items ?? []).map((i: any) => ({ id: i.id, title: i.title, variant_id: i.variant_id, sku: i.variant_sku, quantity: Number(i.quantity), unit_price: Number(i.unit_price) })),
    ship_to: o.shipping_address ? { city: o.shipping_address.city, country_code: o.shipping_address.country_code } : null,
  }
}

export async function listTenantOrders(ctx: any, filters: Record<string, any>, take = 50, skip = 0, fields = ORDER_FIELDS) {
  const scIds = await TenantScope.salesChannelIds(ctx.container, ctx.tenantId)
  if (!scIds.length) return { rows: [], count: 0 }
  // Marketplace vendors only see orders containing their products, and only their own lines and amounts.
  const shares = await vendorOrderShares(ctx)
  const f: Record<string, any> = { ...filters, sales_channel_id: scIds, is_draft_order: false }
  if (shares) {
    const mine = [...shares.keys()]
    const wanted = filters.id ? [].concat(filters.id).filter((id: string) => shares.has(id)) : mine
    if (!wanted.length) return { rows: [], count: 0 }
    f.id = wanted
  }
  const { result } = await getOrdersListWorkflow(ctx.container).run({
    input: { fields, variables: { filters: f, skip, take, order: { created_at: "DESC" } } },
  })
  const r = result as any
  let rows = r.rows ?? r
  if (shares) {
    rows = rows.map((o: any) => {
      const share = shares.get(o.id)
      const ids = new Set<string>((share?.item_ids ?? []) as string[])
      const items = (o.items ?? []).filter((i: any) => ids.has(i.id))
      return { ...o, items, total: Number(share?.subtotal ?? 0), subtotal: Number(share?.subtotal ?? 0), shipping_total: 0, discount_total: 0, tax_total: 0, vendor_share: { vendor_id: share?.vendor_id, subtotal: Number(share?.subtotal ?? 0), commission: Number(share?.commission ?? 0), payout: Number(share?.payout ?? 0), status: share?.status }, payment_collections: undefined, email: null }
    })
  }
  return { rows, count: r.metadata?.count ?? rows.length }
}

defineCapability({
  name: "orders.list",
  vendorAware: true,
  title: "Review orders",
  description: "Lists the selected business's orders, newest first, with payment and fulfillment status. Customer emails are masked.",
  action: "read",
  scope: "orders:read",
  minRole: "viewer",
  tenantScoped: true,
  returnsUntrustedContent: true,
  input: z.object({
    status: z.enum(["pending", "completed", "draft", "archived", "canceled", "requires_action"]).optional(),
    since: z.iso.datetime().optional(),
    limit: z.number().int().min(1).max(100).default(20),
    offset: z.number().int().min(0).default(0),
  }).strict(),
  handler: async (ctx, input) => {
    const filters: any = {}
    if (input.status) filters.status = input.status
    if (input.since) filters.created_at = { $gte: input.since }
    const { rows, count } = await listTenantOrders(ctx, filters, input.limit, input.offset)
    return { orders: rows.map(orderView), count }
  },
})

defineCapability({
  name: "orders.get",
  vendorAware: true,
  title: "Get an order",
  description: "Returns one order of the selected business including items, totals, payments and fulfillments.",
  action: "read",
  scope: "orders:read",
  minRole: "viewer",
  tenantScoped: true,
  returnsUntrustedContent: true,
  input: z.object({ id: z.string() }).strict(),
  handler: async (ctx, input) => {
    await assertScopedOrder(ctx, input.id)
    const { rows } = await listTenantOrders(ctx, { id: input.id }, 1, 0, [...ORDER_FIELDS, "fulfillments.id", "fulfillments.created_at", "fulfillments.shipped_at", "payment_collections.payments.id", "payment_collections.payments.amount", "payment_collections.payments.provider_id", "payment_collections.payments.captured_at"])
    const o = rows[0]
    return {
      ...orderView(o),
      fulfillments: (o.fulfillments ?? []).map((f: any) => ({ id: f.id, created_at: f.created_at, shipped_at: f.shipped_at })),
      payments: (o.payment_collections ?? []).flatMap((pc: any) => pc.payments ?? []).map((p: any) => ({ id: p.id, amount: Number(p.amount), provider_id: p.provider_id, captured_at: p.captured_at })),
    }
  },
})

defineCapability({
  name: "orders.fulfillment.create",
  vendorAware: true,
  title: "Fulfill order items",
  description: "Creates a fulfillment for all (or the listed) unfulfilled items of an order in the selected business, from one of its stock locations. Supports dry_run.",
  action: "write",
  scope: "orders:write",
  minRole: "operator",
  tenantScoped: true,
  input: z.object({
    order_id: z.string(),
    items: z.array(z.object({ id: z.string(), quantity: z.number().int().min(1) })).optional(),
    location_id: z.string().optional(),
  }).strict(),
  preview: async (ctx, input) => {
    await assertScopedOrder(ctx, input.order_id)
    return { order_id: input.order_id, items: input.items ?? "all unfulfilled items", location_id: input.location_id ?? "first business location" }
  },
  handler: async (ctx, input) => {
    const c = ctx.container
    await assertScopedOrder(ctx, input.order_id)
    const shares = await vendorOrderShares(ctx)
    const allowed = shares ? new Set<string>((shares.get(input.order_id)?.item_ids ?? []) as string[]) : null
    if (allowed && input.items?.some((i) => !allowed.has(i.id))) throw new FouladError("forbidden", "You can only fulfill your own items")
    const locs = await TenantScope.stockLocationIds(c, ctx.tenantId!)
    const location_id = input.location_id ?? locs[0]
    if (!locs.includes(location_id)) throw new FouladError("not_found", "Stock location not found in this business")
    let items = input.items
    if (!items) {
      const query = c.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "order", fields: ["items.id", "items.quantity", "items.detail.fulfilled_quantity"], filters: { id: input.order_id } })
      items = (data[0]?.items ?? []).filter((i: any) => !allowed || allowed.has(i.id)).map((i: any) => ({ id: i.id, quantity: Number(i.quantity) - Number(i.detail?.fulfilled_quantity ?? 0) })).filter((i: any) => i.quantity > 0)
    }
    if (!items!.length) throw new FouladError("conflict", "Nothing left to fulfill")
    const { result } = await createOrderFulfillmentWorkflow(c).run({ input: { order_id: input.order_id, items: items!, location_id, created_by: `${ctx.actor.type}:${ctx.actor.id}` } })
    return { fulfillment_id: (result as any).id, order_id: input.order_id, items }
  },
})

defineCapability({
  name: "orders.refund",
  title: "Refund an order payment (approval required)",
  description: "Refunds all or part of an order's captured payment. Sensitive: creates an approval request; nothing is refunded until a human manager approves.",
  action: "sensitive",
  scope: "payments:sensitive",
  minRole: "manager",
  tenantScoped: true,
  input: z.object({ order_id: z.string(), amount: z.number().positive().optional(), note: z.string().max(500).optional() }).strict(),
  preview: async (ctx, input) => {
    await TenantScope.assertOrder(ctx.container, ctx.tenantId!, input.order_id)
    const { rows } = await listTenantOrders(ctx, { id: input.order_id }, 1, 0, ["id", "display_id", "total", "currency_code", "payment_collections.payments.id", "payment_collections.payments.amount", "payment_collections.payments.captured_at"])
    const o = rows[0]
    const pay = (o.payment_collections ?? []).flatMap((pc: any) => pc.payments ?? []).find((p: any) => p.captured_at)
    return { order: o.display_id, order_total: Number(o.total), currency_code: o.currency_code, payment_id: pay?.id ?? null, refund_amount: input.amount ?? (pay ? Number(pay.amount) : null) }
  },
  handler: async (ctx, input) => {
    await TenantScope.assertOrder(ctx.container, ctx.tenantId!, input.order_id)
    const { rows } = await listTenantOrders(ctx, { id: input.order_id }, 1, 0, ["id", "payment_collections.payments.id", "payment_collections.payments.captured_at"])
    const pay = (rows[0].payment_collections ?? []).flatMap((pc: any) => pc.payments ?? []).find((p: any) => p.captured_at)
    if (!pay) throw new FouladError("conflict", "Order has no captured payment to refund")
    const { result } = await refundPaymentWorkflow(ctx.container).run({ input: { payment_id: pay.id, amount: input.amount, note: input.note, created_by: `${ctx.actor.type}:${ctx.actor.id}` } as any })
    return { payment_id: pay.id, refunded: input.amount ?? "full", status: (result as any)?.id ? "refunded" : "submitted" }
  },
})

defineCapability({
  name: "customers.list",
  title: "Review customers",
  description: "Lists customers of the selected business. Emails and phone numbers are masked; addresses and payment data are never returned.",
  action: "read",
  scope: "customers:read",
  minRole: "viewer",
  tenantScoped: true,
  returnsUntrustedContent: true,
  input: z.object({ q: z.string().max(100).optional(), limit: z.number().int().min(1).max(100).default(20), offset: z.number().int().min(0).default(0) }).strict(),
  handler: async (ctx, input) => {
    const ids = await TenantScope.customerIds(ctx.container, ctx.tenantId!)
    if (!ids.length) return { customers: [], count: 0 }
    const [rows, count] = await ctx.container.resolve(Modules.CUSTOMER).listAndCountCustomers({ id: ids, ...(input.q ? { q: input.q } : {}) } as any, { take: input.limit, skip: input.offset, order: { created_at: "DESC" } })
    return {
      customers: rows.map((cu: any) => ({ id: cu.id, first_name: cu.first_name, last_name: cu.last_name ? `${cu.last_name[0]}.` : null, email: maskEmail(cu.email), phone: maskPhone(cu.phone), has_account: cu.has_account, created_at: cu.created_at })),
      count,
    }
  },
})
