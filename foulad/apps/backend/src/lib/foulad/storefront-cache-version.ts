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
 * - the business record (settings, theme, content, checkout policy: `tenant.updated_at`);
 * - the website (published version, publish time, `updated_at`); the public website URL is added by the route;
 * - the PUBLISHED products in the storefront's sales channels: membership, product, variant, price, stocked quantity,
 *   image and option rows, including deletions (`deleted_at`) and hard deletes (counts and link hashes);
 * - the business's categories (the set of ids, their rows) and which products are in which category.
 *
 * Deliberately NOT covered: reserved quantities (orders must not show up as version changes; stock reserved by orders
 * shows within the storefront's normal TTLs), delivery options, payment methods, the verification badge and booking
 * services (all bounded by the storefront's TTLs; see docs/storefront.md).
 *
 * Public endpoint, so the stamp is memoised per business and sales channels for STAMP_TTL_MS in this process, with a
 * single flight: concurrent requests share one computation. A business-record change skips the memo (it is in the key).
 * Returns null when it cannot be computed; the Worker then does not cache HTML for that business.
 */
export const STAMP_TTL_MS = 10_000
const memo = new Map<string, { at: number; p: Promise<string | null> }>()

/** Exposed for tests. */
export function resetStampMemo() {
  memo.clear()
}

export function storefrontCacheVersion(c: C, tenant: { id: string; updated_at?: Date | string | null }, salesChannelIds: string[]): Promise<string | null> {
  const key = `${tenant.id}|${[...salesChannelIds].sort().join(",")}|${ts(tenant.updated_at)}`
  const hit = memo.get(key)
  if (hit && Date.now() - hit.at < STAMP_TTL_MS) return hit.p
  if (memo.size > 1000) memo.clear()
  const p = computeStamp(c, tenant, salesChannelIds)
  memo.set(key, { at: Date.now(), p })
  return p
}

async function computeStamp(c: C, tenant: { id: string; updated_at?: Date | string | null }, salesChannelIds: string[]): Promise<string | null> {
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
      [...catIds].sort().join(","),
      ...STAMP_COLUMNS.map((k) => (r[k] instanceof Date ? ts(r[k]) : String(r[k] ?? ""))),
    ]
    return crypto.createHash("sha256").update(parts.join(";")).digest("hex").slice(0, 16)
  } catch {
    return null
  }
}

/** Combines the stamp with values the route computes anyway (the public website URL, which follows the primary domain). */
export function withExtras(stamp: string | null, extras: Array<string | null | undefined>) {
  if (!stamp) return null
  return crypto.createHash("sha256").update([stamp, ...extras.map((x) => x ?? "")].join(";")).digest("hex").slice(0, 16)
}

const ts = (v: unknown) => (v ? String(new Date(v as any).getTime()) : "")

/** Changed-at (latest of updated_at and deleted_at). */
const changed = (a: string) => `greatest(${a}.updated_at, coalesce(${a}.deleted_at, ${a}.updated_at))`
/** Order-independent hash of a set of rows (no sort needed). */
const setHash = (expr: string) => `coalesce(sum(hashtext(${expr})::bigint), 0)`

export const STAMP_COLUMNS = [
  "ch_t", "n_products", "p_t", "v_t", "n_variants", "price_t", "n_prices", "stock_h", "n_levels",
  "img_t", "n_images", "opt_t", "n_opt_links", "vo_h", "cat_h", "cat_t",
]

export const STAMP_SQL = `
with ch as (
  select psc.product_id, ${changed("psc")} as t, psc.deleted_at is null as live
    from product_sales_channel psc where psc.sales_channel_id = any(?)
), pr as (
  select distinct p.id, ${changed("p")} as t from product p join ch on ch.product_id = p.id and ch.live
   where p.status = 'published' and p.deleted_at is null
), v as (
  select pv.id, ${changed("pv")} as t, pv.deleted_at is null as live
    from product_variant pv where pv.product_id in (select id from pr)
), prices as (
  select max(greatest(${changed("pvps")}, ${changed("x")})) as t,
         count(*) filter (where pvps.deleted_at is null and x.deleted_at is null) as n
    from product_variant_price_set pvps join price x on x.price_set_id = pvps.price_set_id
   where pvps.variant_id in (select id from v)
), stock as (
  select ${setHash("il.inventory_item_id || ':' || il.location_id || ':' || il.stocked_quantity")} as h, count(*) as n
    from product_variant_inventory_item pvii join inventory_level il on il.inventory_item_id = pvii.inventory_item_id and il.deleted_at is null
   where pvii.deleted_at is null and pvii.variant_id in (select id from v where live)
), images as (
  select max(${changed("i")}) as t, count(*) filter (where i.deleted_at is null) as n from image i where i.product_id in (select id from pr)
), opt_links as (
  select ppo.product_option_id, ${changed("ppo")} as t, ppo.deleted_at is null as live
    from product_product_option ppo where ppo.product_id in (select id from pr)
), options as (
  select greatest(
           (select max(t) from opt_links),
           (select max(${changed("po")}) from product_option po where po.id in (select product_option_id from opt_links)),
           (select max(${changed("pov")}) from product_option_value pov where pov.option_id in (select product_option_id from opt_links))
         ) as t,
         (select count(*) from opt_links where live) as n
)
select
  (select max(t) from ch) as ch_t,
  (select count(*) from pr) as n_products,
  (select max(t) from pr) as p_t,
  (select max(t) from v) as v_t,
  (select count(*) from v where live) as n_variants,
  (select t from prices) as price_t,
  (select n from prices) as n_prices,
  (select h from stock) as stock_h,
  (select n from stock) as n_levels,
  (select t from images) as img_t,
  (select n from images) as n_images,
  (select t from options) as opt_t,
  (select n from options) as n_opt_links,
  (select ${setHash("pvo.variant_id || ':' || pvo.option_value_id")} from product_variant_option pvo where pvo.variant_id in (select id from v where live)) as vo_h,
  (select ${setHash("pcp.product_id || ':' || pcp.product_category_id")} from product_category_product pcp where pcp.product_id in (select id from pr)) as cat_h,
  (select max(${changed("pc")}) from product_category pc where pc.id = any(?)) as cat_t
`
