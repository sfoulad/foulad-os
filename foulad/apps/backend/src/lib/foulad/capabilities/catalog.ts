import crypto from "crypto"
import { z } from "zod"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createInventoryLevelsWorkflow,
  createProductCategoriesWorkflow,
  createProductsWorkflow,
  deleteProductsWorkflow,
  updateProductsWorkflow,
  updateProductVariantsWorkflow,
} from "@medusajs/medusa/core-flows"
import { defineCapability } from "../registry"
import { TenantScope, tenantCategoryIds, scopedProductIds, assertScopedProduct } from "../scope"
import { MARKETPLACE_MODULE } from "../../../modules/marketplace"
import { FouladError } from "../errors"
import { TENANT_MODULE } from "../../../modules/tenant"

const money = z.number().nonnegative().max(1_000_000).describe("Amount in major units, e.g. 12.5 = 12.500 BHD")
const handle = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120)

const PRODUCT_FIELDS = [
  "id", "title", "subtitle", "handle", "status", "description", "thumbnail", "created_at", "updated_at",
  "categories.id", "categories.name",
  "variants.id", "variants.title", "variants.sku", "variants.manage_inventory",
  "variants.prices.amount", "variants.prices.currency_code",
]

function view(p: any) {
  return {
    id: p.id, title: p.title, subtitle: p.subtitle, handle: p.handle, status: p.status,
    description: p.description, thumbnail: p.thumbnail,
    categories: (p.categories ?? []).map((c: any) => ({ id: c.id, name: c.name })),
    variants: (p.variants ?? []).map((v: any) => ({
      id: v.id, title: v.title, sku: v.sku, manage_inventory: v.manage_inventory,
      prices: (v.prices ?? []).map((pr: any) => ({ amount: Number(pr.amount), currency_code: pr.currency_code })),
    })),
    updated_at: p.updated_at,
  }
}

async function tenantCurrency(container: any, tenantId: string) {
  const t = await container.resolve(TENANT_MODULE).retrieveTenant(tenantId)
  return t.default_currency_code as string
}

async function linkToTenant(container: any, tenantId: string, module: string, key: string, ids: string[]) {
  if (!ids.length) return
  const link = container.resolve(ContainerRegistrationKeys.LINK)
  await link.create(ids.map((id) => ({ foulad_tenant: { foulad_tenant_id: tenantId }, [module]: { [key]: id } })))
}

defineCapability({
  name: "catalog.products.search",
  vendorAware: true,
  title: "Search products",
  description: "Searches the selected business's products by text (title/handle/description) and status. Returns variants, SKUs and prices. Only this business's products are visible.",
  action: "read",
  scope: "catalog:read",
  minRole: "viewer",
  tenantScoped: true,
  returnsUntrustedContent: true,
  input: z.object({
    q: z.string().max(200).optional(),
    status: z.enum(["draft", "proposed", "published", "rejected"]).optional(),
    limit: z.number().int().min(1).max(100).default(20),
    offset: z.number().int().min(0).default(0),
  }).strict(),
  handler: async (ctx, input) => {
    const ids = await scopedProductIds(ctx)
    if (!ids.length) return { products: [], count: 0 }
    const query = ctx.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data, metadata } = await query.graph({
      entity: "product",
      fields: PRODUCT_FIELDS,
      filters: { id: ids, ...(input.q ? { q: input.q } : {}), ...(input.status ? { status: input.status } : {}) } as any,
      pagination: { take: input.limit, skip: input.offset, order: { updated_at: "DESC" } },
    })
    return { products: data.map(view), count: metadata?.count ?? data.length }
  },
})

defineCapability({
  name: "catalog.products.get",
  vendorAware: true,
  title: "Get a product",
  description: "Returns one product of the selected business by id or handle.",
  action: "read",
  scope: "catalog:read",
  minRole: "viewer",
  tenantScoped: true,
  returnsUntrustedContent: true,
  input: z.object({ id: z.string().optional(), handle: handle.optional() }).strict().refine((v) => v.id || v.handle, "id or handle required"),
  handler: async (ctx, input) => {
    const ids = await scopedProductIds(ctx)
    const query = ctx.container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "product", fields: PRODUCT_FIELDS, filters: (input.id ? { id: input.id } : { id: ids, handle: input.handle }) as any })
    const p = data.find((d: any) => ids.includes(d.id))
    if (!p) throw new FouladError("not_found", "Product not found in this business")
    return view(p)
  },
})

const createInput = z.object({
  title: z.string().min(1).max(200),
  title_ar: z.string().max(200).optional().describe("Arabic title (stored in product metadata)"),
  handle: handle.optional(),
  description: z.string().max(5000).optional(),
  description_ar: z.string().max(5000).optional(),
  status: z.enum(["draft", "published"]).default("draft"),
  thumbnail: z.url().optional(),
  images: z.array(z.url()).max(20).optional().describe("Additional image URLs (https), in display order"),
  external_id: z.string().min(1).max(120).optional().describe("Your own id for this product (for example from a previous shop); stored for imports and reconciliation"),
  category_ids: z.array(z.string()).max(10).default([]),
  variants: z.array(z.object({
    title: z.string().min(1).max(100).default("Default"),
    sku: z.string().max(64).optional(),
    price: money,
    initial_stock: z.number().int().min(0).max(1_000_000).default(0),
  })).min(1).max(50),
}).strict()

defineCapability({
  name: "catalog.products.create",
  vendorAware: true,
  title: "Create a product",
  description: "Creates a product in the selected business with one or more variants priced in the business currency, attaches it to the business's sales channel and seeds stock at the business's stock locations. Supports dry_run. Defaults to draft.",
  action: "write",
  scope: "catalog:write",
  minRole: "operator",
  tenantScoped: true,
  input: createInput,
  preview: async (ctx, input) => ({
    will_create: { title: input.title, status: input.status, variants: input.variants.map((v) => ({ title: v.title, sku: v.sku, price: v.price, currency: "tenant default" })) },
    sales_channels: await TenantScope.salesChannelIds(ctx.container, ctx.tenantId!),
  }),
  handler: async (ctx, input) => {
    const c = ctx.container
    const [scIds, locIds, catIds, currency] = await Promise.all([
      TenantScope.salesChannelIds(c, ctx.tenantId!),
      TenantScope.stockLocationIds(c, ctx.tenantId!),
      tenantCategoryIds(c, ctx.tenantId!),
      tenantCurrency(c, ctx.tenantId!),
    ])
    for (const id of input.category_ids) if (!catIds.includes(id)) throw new FouladError("not_found", `Category ${id} not found in this business`)
    const fulfillment = c.resolve(Modules.FULFILLMENT)
    const [profile] = await fulfillment.listShippingProfiles({ type: "default" }, { take: 1 })
    // Handles are platform-unique in Medusa: namespace by business and de-duplicate so two
    // sellers can list products with the same title (Arabic-only titles get a short random slug).
    const tenantRec = await c.resolve(TENANT_MODULE).retrieveTenant(ctx.tenantId!)
    const productModule = c.resolve(Modules.PRODUCT)
    const slug = input.title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)
    const baseHandle = input.handle ?? `${tenantRec.handle}-${slug || crypto.randomBytes(3).toString("hex")}`
    let productHandle = baseHandle
    for (let n = 2; (await productModule.listProducts({ handle: productHandle }, { take: 1, withDeleted: true })).length; n++) {
      if (input.handle) throw new FouladError("conflict", `Handle ${input.handle} is already used`)
      productHandle = `${baseHandle}-${n}`
    }
    const { result } = await createProductsWorkflow(c).run({
      input: {
        products: [{
          title: input.title,
          handle: productHandle,
          description: input.description,
          status: input.status,
          thumbnail: input.thumbnail,
          images: input.images?.map((url) => ({ url })),
          shipping_profile_id: profile?.id,
          category_ids: input.category_ids,
          metadata: { title_ar: input.title_ar, description_ar: input.description_ar, created_via: ctx.channel, ...(input.external_id ? { external_id: input.external_id } : {}) },
          sales_channels: scIds.map((id) => ({ id })),
          options: [{ title: "Variant", values: input.variants.map((v) => v.title) }],
          variants: input.variants.map((v) => ({
            title: v.title,
            sku: v.sku,
            manage_inventory: true,
            options: { Variant: v.title },
            prices: [{ amount: v.price, currency_code: currency }],
          })),
        }],
      },
    })
    const product = result[0]
    await linkToTenant(c, ctx.tenantId!, Modules.PRODUCT, "product_id", [product.id])
    if (ctx.vendorId) {
      await c.resolve(ContainerRegistrationKeys.LINK).create({ [MARKETPLACE_MODULE]: { foulad_vendor_id: ctx.vendorId }, [Modules.PRODUCT]: { product_id: product.id } })
    }

    // Seed inventory levels at every tenant location (first location gets the initial stock).
    const query = c.resolve(ContainerRegistrationKeys.QUERY)
    const { data: vars } = await query.graph({ entity: "variant", fields: ["id", "title", "inventory_items.inventory_item_id"], filters: { product_id: product.id } })
    const levels: any[] = []
    for (const v of vars) {
      const item = v.inventory_items?.[0]?.inventory_item_id
      const spec = input.variants.find((s) => s.title === v.title)
      if (!item) continue
      locIds.forEach((loc, i) => levels.push({ inventory_item_id: item, location_id: loc, stocked_quantity: i === 0 ? spec?.initial_stock ?? 0 : 0 }))
    }
    if (levels.length) await createInventoryLevelsWorkflow(c).run({ input: { inventory_levels: levels } })
    return { id: product.id, handle: product.handle, status: product.status, variants: vars.map((v: any) => ({ id: v.id, title: v.title })) }
  },
})

defineCapability({
  name: "catalog.products.update",
  vendorAware: true,
  title: "Update a product",
  description: "Updates title, description, Arabic texts, status (draft/published), thumbnail or categories of a product in the selected business. Prices are changed with catalog.prices.bulk_update.",
  action: "write",
  scope: "catalog:write",
  minRole: "operator",
  tenantScoped: true,
  input: z.object({
    id: z.string(),
    title: z.string().min(1).max(200).optional(),
    title_ar: z.string().max(200).optional(),
    description: z.string().max(5000).optional(),
    description_ar: z.string().max(5000).optional(),
    status: z.enum(["draft", "published"]).optional(),
    thumbnail: z.url().optional(),
    category_ids: z.array(z.string()).max(10).optional(),
  }).strict(),
  preview: async (ctx, input) => {
    await assertScopedProduct(ctx, input.id)
    return { will_update: input }
  },
  handler: async (ctx, input) => {
    const c = ctx.container
    await assertScopedProduct(ctx, input.id)
    if (input.category_ids) {
      const catIds = await tenantCategoryIds(c, ctx.tenantId!)
      for (const id of input.category_ids) if (!catIds.includes(id)) throw new FouladError("not_found", `Category ${id} not found in this business`)
    }
    const product = await c.resolve(Modules.PRODUCT).retrieveProduct(input.id)
    const { id, title_ar, description_ar, ...rest } = input
    const metadata = { ...(product.metadata ?? {}), ...(title_ar !== undefined ? { title_ar } : {}), ...(description_ar !== undefined ? { description_ar } : {}) }
    const { result } = await updateProductsWorkflow(c).run({ input: { selector: { id }, update: { ...rest, metadata } as any } })
    return { id: result[0].id, status: result[0].status, title: result[0].title, updated_at: result[0].updated_at }
  },
})

defineCapability({
  name: "catalog.products.delete",
  vendorAware: true,
  title: "Delete products (approval required)",
  description: "Deletes products from the selected business. Sensitive: creates an approval request that a human manager must approve before anything is deleted.",
  action: "sensitive",
  scope: "catalog:write",
  minRole: "manager",
  tenantScoped: true,
  input: z.object({ ids: z.array(z.string()).min(1).max(50) }).strict(),
  preview: async (ctx, input) => {
    for (const id of input.ids) await assertScopedProduct(ctx, id)
    const products = await ctx.container.resolve(Modules.PRODUCT).listProducts({ id: input.ids }, { select: ["id", "title", "status"] })
    return { will_delete: products.map((p: any) => ({ id: p.id, title: p.title, status: p.status })) }
  },
  handler: async (ctx, input) => {
    for (const id of input.ids) await assertScopedProduct(ctx, id)
    await deleteProductsWorkflow(ctx.container).run({ input: { ids: input.ids } })
    return { deleted: input.ids }
  },
})

const priceChanges = z.object({
  changes: z.array(z.object({ variant_id: z.string(), amount: money })).min(1).max(500),
}).strict()

async function priceDiff(ctx: any, input: z.infer<typeof priceChanges>) {
  const query = ctx.container.resolve(ContainerRegistrationKeys.QUERY)
  const currency = await tenantCurrency(ctx.container, ctx.tenantId)
  const productIds = await scopedProductIds(ctx)
  const { data } = await query.graph({ entity: "variant", fields: ["id", "title", "product_id", "product.title", "prices.amount", "prices.currency_code"], filters: { id: input.changes.map((c) => c.variant_id) } })
  return input.changes.map((ch) => {
    const v = data.find((d: any) => d.id === ch.variant_id)
    if (!v || !productIds.includes(v.product_id)) throw new FouladError("not_found", `Variant ${ch.variant_id} not found in this business`)
    const old = v.prices?.find((p: any) => p.currency_code === currency)
    return { variant_id: v.id, product: v.product?.title, variant: v.title, currency_code: currency, old_amount: old ? Number(old.amount) : null, new_amount: ch.amount, prices: v.prices }
  })
}

defineCapability({
  name: "catalog.prices.bulk_update",
  vendorAware: true,
  title: "Bulk-change variant prices (approval required)",
  description: "Changes prices of many variants in the business currency. Sensitive: returns a before/after preview and requires human approval before applying.",
  action: "sensitive",
  scope: "catalog:write",
  minRole: "manager",
  tenantScoped: true,
  input: priceChanges,
  preview: async (ctx, input) => ({ changes: (await priceDiff(ctx, input)).map(({ prices, ...r }) => r) }),
  handler: async (ctx, input) => {
    const diff = await priceDiff(ctx, input)
    await updateProductVariantsWorkflow(ctx.container).run({
      input: {
        product_variants: diff.map((d) => ({
          id: d.variant_id,
          prices: [
            ...(d.prices ?? []).filter((p: any) => p.currency_code !== d.currency_code).map((p: any) => ({ amount: Number(p.amount), currency_code: p.currency_code })),
            { amount: d.new_amount, currency_code: d.currency_code },
          ],
        })),
      },
    })
    return { updated: diff.map(({ prices, ...r }) => r) }
  },
})

defineCapability({
  name: "catalog.categories.list",
  vendorAware: true,
  title: "List categories",
  description: "Lists the selected business's product categories.",
  action: "read",
  scope: "catalog:read",
  minRole: "viewer",
  tenantScoped: true,
  returnsUntrustedContent: true,
  input: z.object({}).strict(),
  handler: async (ctx) => {
    const ids = await tenantCategoryIds(ctx.container, ctx.tenantId!)
    if (!ids.length) return []
    const cats = await ctx.container.resolve(Modules.PRODUCT).listProductCategories({ id: ids }, { take: 500 })
    return cats.map((c: any) => ({ id: c.id, name: c.name, handle: c.handle, name_ar: c.metadata?.name_ar ?? null, parent_category_id: c.parent_category_id, is_active: c.is_active }))
  },
})

defineCapability({
  name: "catalog.categories.create",
  title: "Create a category",
  description: "Creates a product category in the selected business (optionally under a parent category of the same business).",
  action: "write",
  scope: "catalog:write",
  minRole: "operator",
  tenantScoped: true,
  input: z.object({ name: z.string().min(1).max(120), name_ar: z.string().max(120).optional(), handle: handle.optional(), parent_category_id: z.string().optional() }).strict(),
  handler: async (ctx, input) => {
    const c = ctx.container
    const t = await c.resolve(TENANT_MODULE).retrieveTenant(ctx.tenantId!)
    if (input.parent_category_id && !(await tenantCategoryIds(c, t.id)).includes(input.parent_category_id)) {
      throw new FouladError("not_found", "Parent category not found in this business")
    }
    // Category handles are globally unique in Medusa, so namespace them by tenant.
    const h = `${t.handle}-${input.handle ?? (input.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "category")}`
    const { result } = await createProductCategoriesWorkflow(c).run({
      input: { product_categories: [{ name: input.name, handle: h, is_active: true, parent_category_id: input.parent_category_id ?? null, metadata: { name_ar: input.name_ar } }] },
    })
    await linkToTenant(c, t.id, Modules.PRODUCT, "product_category_id", [result[0].id])
    return { id: result[0].id, name: result[0].name, handle: result[0].handle }
  },
})
