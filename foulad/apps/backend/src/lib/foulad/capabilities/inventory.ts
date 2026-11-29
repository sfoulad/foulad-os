import { z } from "zod"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createInventoryLevelsWorkflow, updateInventoryLevelsWorkflow } from "@medusajs/medusa/core-flows"
import { defineCapability } from "../registry"
import { TenantScope, scopedProductIds, assertScopedProduct } from "../scope"
import { FouladError } from "../errors"
import { locationReadiness } from "../address/core"
import { schemaFor } from "../address/schema"

export async function tenantInventory(ctx: any, opts: { product_id?: string; low_stock_threshold?: number } = {}) {
  const c = ctx.container
  const [productIds, locIds] = await Promise.all([scopedProductIds(ctx), TenantScope.stockLocationIds(c, ctx.tenantId)])
  const ids = opts.product_id ? productIds.filter((p) => p === opts.product_id) : productIds
  if (!ids.length) return []
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "variant",
    fields: ["id", "title", "sku", "product_id", "product.title", "inventory_items.inventory_item_id", "inventory_items.inventory.location_levels.location_id", "inventory_items.inventory.location_levels.stocked_quantity", "inventory_items.inventory.location_levels.reserved_quantity"],
    filters: { product_id: ids },
  })
  const rows: any[] = []
  for (const v of data) {
    for (const ii of v.inventory_items ?? []) {
      for (const lvl of ii.inventory?.location_levels ?? []) {
        if (!locIds.includes(lvl.location_id)) continue // never show other tenants' locations
        const stocked = Number(lvl.stocked_quantity), reserved = Number(lvl.reserved_quantity)
        rows.push({ product_id: v.product_id, product: v.product?.title, variant_id: v.id, variant: v.title, sku: v.sku, inventory_item_id: ii.inventory_item_id, location_id: lvl.location_id, stocked_quantity: stocked, reserved_quantity: reserved, available_quantity: stocked - reserved })
      }
    }
  }
  return opts.low_stock_threshold !== undefined ? rows.filter((r) => r.available_quantity <= opts.low_stock_threshold!) : rows
}

defineCapability({
  name: "inventory.levels.list",
  vendorAware: true,
  title: "Query inventory levels",
  description: "Lists stocked, reserved and available quantities per variant and stock location for the selected business. Optionally filter by product or a low-stock threshold.",
  action: "read",
  scope: "inventory:read",
  minRole: "viewer",
  tenantScoped: true,
  returnsUntrustedContent: true,
  input: z.object({ product_id: z.string().optional(), low_stock_threshold: z.number().int().min(0).optional() }).strict(),
  handler: async (ctx, input) => tenantInventory(ctx, input),
})

defineCapability({
  name: "inventory.stock_locations.list",
  vendorAware: true,
  title: "List stock locations",
  description: "Lists the selected business's stock locations (warehouses, shops, vending machines). Each branch includes its saved structured address (sedra_address, as set with locations.address.set, or null) with address_ready and address_missing.",
  action: "read",
  scope: "inventory:read",
  minRole: "viewer",
  tenantScoped: true,
  input: z.object({}).strict(),
  handler: async (ctx) => {
    const ids = await TenantScope.stockLocationIds(ctx.container, ctx.tenantId!)
    if (!ids.length) return []
    const locs = await ctx.container.resolve(Modules.STOCK_LOCATION).listStockLocations({ id: ids }, { relations: ["address"] })
    // Additive (Sedra Apple branch editor): the branch's saved structured address and whether it is complete.
    // Business-owned data, so AI callers see it too.
    return Promise.all(locs.map(async (l: any) => {
      const sa = l.metadata?.sedra_address?.v === 1 ? l.metadata.sedra_address : null
      const r = sa ? locationReadiness(await schemaFor(ctx.container, sa.country_code), sa) : { address_ready: false, address_missing: null }
      return { id: l.id, name: l.name, city: l.address?.city ?? null, country_code: l.address?.country_code ?? null, kind: l.metadata?.kind ?? "warehouse", sedra_address: sa, ...r }
    }))
  },
})

defineCapability({
  name: "inventory.levels.set",
  vendorAware: true,
  title: "Set stock quantity",
  description: "Sets the stocked quantity of a variant at one of the business's stock locations (absolute value, or a relative adjustment with `adjust_by`). Supports dry_run.",
  action: "write",
  scope: "inventory:write",
  minRole: "operator",
  tenantScoped: true,
  input: z.object({
    variant_id: z.string(),
    location_id: z.string(),
    stocked_quantity: z.number().int().min(0).max(1_000_000).optional(),
    adjust_by: z.number().int().min(-1_000_000).max(1_000_000).optional(),
    note: z.string().max(500).optional(),
  }).strict().refine((v) => (v.stocked_quantity === undefined) !== (v.adjust_by === undefined), "Provide exactly one of stocked_quantity or adjust_by"),
  preview: async (ctx, input) => {
    await TenantScope.assertStockLocation(ctx.container, ctx.tenantId!, input.location_id)
    const rows = (await tenantInventory(ctx)).filter((r) => r.variant_id === input.variant_id && r.location_id === input.location_id)
    const current = rows[0]?.stocked_quantity ?? 0
    return { variant_id: input.variant_id, location_id: input.location_id, current, new: input.stocked_quantity ?? current + (input.adjust_by ?? 0) }
  },
  handler: async (ctx, input) => {
    const c = ctx.container
    await TenantScope.assertStockLocation(c, ctx.tenantId!, input.location_id)
    const query = c.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "variant", fields: ["id", "product_id", "inventory_items.inventory_item_id"], filters: { id: input.variant_id } })
    const v = data[0]
    if (!v) throw new FouladError("not_found", "Variant not found in this business")
    await assertScopedProduct(ctx, v.product_id)
    const itemId = v.inventory_items?.[0]?.inventory_item_id
    if (!itemId) throw new FouladError("conflict", "Variant does not manage inventory")
    const inv = c.resolve(Modules.INVENTORY)
    const [lvl] = await inv.listInventoryLevels({ inventory_item_id: itemId, location_id: input.location_id }, { take: 1 })
    const current = lvl ? Number(lvl.stocked_quantity) : 0
    const target = input.stocked_quantity ?? current + (input.adjust_by ?? 0)
    if (target < 0) throw new FouladError("invalid_input", `Adjustment would make stock negative (current ${current})`)
    if (lvl) await updateInventoryLevelsWorkflow(c).run({ input: { updates: [{ inventory_item_id: itemId, location_id: input.location_id, stocked_quantity: target }] } })
    else await createInventoryLevelsWorkflow(c).run({ input: { inventory_levels: [{ inventory_item_id: itemId, location_id: input.location_id, stocked_quantity: target }] } })
    return { variant_id: input.variant_id, location_id: input.location_id, previous: current, stocked_quantity: target }
  },
})
