import crypto from "crypto"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { WEBSITE_MODULE } from "../../modules/website"
import { tenantCategoryIds } from "./scope"

type C = any

/**
 * Storefront cache version for one business (additive `cache_version` on GET /store/sedra/tenant).
 *
 * The storefront Worker puts it into its edge cache keys (public Store API reads and anonymous HTML), so any change
 * below produces new keys at once instead of waiting for TTLs. It changes when any of these change:
 * - the business record (settings, theme, content: `tenant.updated_at`);
 * - the website (published version, publish time, `updated_at`);
 * - the products in the storefront's sales channels: membership, product, variant, price and stock rows
 *   (stocked and reserved quantities live on `inventory_level`, so orders change it too), including deletions
 *   (`deleted_at`) and hard deletes (row counts);
 * - the business's categories and product-category links.
 *
 * Not covered (bounded by the storefront's TTLs instead): delivery options, payment methods, verification badge.
 * Returns null when it cannot be computed; the Worker then does not cache HTML for that business.
 */
export async function storefrontCacheVersion(c: C, tenant: { id: string; updated_at?: Date | string | null }, salesChannelIds: string[]): Promise<string | null> {
  try {
    const [catIds, sites] = await Promise.all([
      tenantCategoryIds(c, tenant.id),
      c.resolve(WEBSITE_MODULE).listWebsites({ tenant_id: tenant.id }, { take: 1 }),
    ])
    const site = sites?.[0]
    const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(STAMP_SQL, [salesChannelIds, catIds])
    const r = rows?.[0] ?? {}
    const parts = [
      ts(tenant.updated_at),
      site ? `${site.published_version ?? ""}|${ts(site.published_at)}|${ts(site.updated_at)}` : "-",
      ...STAMP_COLUMNS.map((k) => (r[k] instanceof Date ? ts(r[k]) : String(r[k] ?? ""))),
    ]
    return crypto.createHash("sha256").update(parts.join(";")).digest("hex").slice(0, 16)
  } catch {
    return null
  }
}

const ts = (v: unknown) => (v ? String(new Date(v as any).getTime()) : "")

/** Changed-at (latest of updated_at and deleted_at) and row counts, scoped to the storefront's sales channels. */
const changed = (a: string) => `greatest(${a}.updated_at, coalesce(${a}.deleted_at, ${a}.updated_at))`

export const STAMP_COLUMNS = ["ch_t", "n_products", "p_t", "v_t", "n_variants", "price_t", "n_prices", "stock_t", "n_levels", "n_cat_links", "cat_t"]

export const STAMP_SQL = `
with ch as (
  select psc.product_id, ${changed("psc")} as t, psc.deleted_at is null as live
    from product_sales_channel psc where psc.sales_channel_id = any(?)
), pr as (select distinct product_id from ch where live),
v as (
  select pv.id, ${changed("pv")} as t, pv.deleted_at is null as live
    from product_variant pv where pv.product_id in (select product_id from pr)
)
select
  (select max(t) from ch) as ch_t,
  (select count(*) from pr) as n_products,
  (select max(${changed("p")}) from product p where p.id in (select product_id from pr)) as p_t,
  (select max(t) from v) as v_t,
  (select count(*) from v where live) as n_variants,
  (select max(greatest(${changed("pvps")}, ${changed("x")})) from product_variant_price_set pvps
     join price x on x.price_set_id = pvps.price_set_id where pvps.variant_id in (select id from v)) as price_t,
  (select count(*) from product_variant_price_set pvps join price x on x.price_set_id = pvps.price_set_id and x.deleted_at is null
     where pvps.deleted_at is null and pvps.variant_id in (select id from v)) as n_prices,
  (select max(greatest(${changed("pvii")}, ${changed("il")})) from product_variant_inventory_item pvii
     join inventory_level il on il.inventory_item_id = pvii.inventory_item_id where pvii.variant_id in (select id from v)) as stock_t,
  (select count(*) from product_variant_inventory_item pvii join inventory_level il on il.inventory_item_id = pvii.inventory_item_id and il.deleted_at is null
     where pvii.deleted_at is null and pvii.variant_id in (select id from v)) as n_levels,
  (select count(*) from product_category_product pcp where pcp.product_id in (select product_id from pr)) as n_cat_links,
  (select max(${changed("pc")}) from product_category pc where pc.id = any(?)) as cat_t
`
