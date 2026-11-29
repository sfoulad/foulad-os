/**
 * Product feeds for search engines and AI shopping surfaces, built only from the public Store API data the
 * storefront already shows (published products, calculated prices, availability). Adapters, not commitments:
 * nothing is submitted anywhere; merchants (or Sedra later) point Google Merchant Center or an agentic commerce
 * partner at these URLs.
 *
 * - google.xml: Google Merchant Center RSS 2.0 product feed (g: namespace).
 * - products.json: ACP-style product feed (OpenAI Agentic Commerce Protocol product fields) in JSON.
 */
import { loc, type Locale } from "./i18n"

const esc = (x: unknown) => String(x ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const strip = (x: string) => x.replace(/\s+/g, " ").trim()

export type FeedItem = { id: string; group_id: string; title: string; description: string; link: string; image: string | null; images: string[]; price: number | null; currency: string; availability: "in_stock" | "out_of_stock"; brand: string; category: string | null; sku: string | null; variant_title: string | null; inventory: number | null }

export function feedItems(products: any[], o: { origin: string; brand: string; locale: Locale; currency: string }): FeedItem[] {
  const out: FeedItem[] = []
  for (const p of products) {
    const images = [...new Set([p.thumbnail, ...(p.images ?? []).map((i: any) => i.url)].filter(Boolean))] as string[]
    const vs: any[] = p.variants?.length ? p.variants : [null]
    for (const v of vs) {
      const qty = v?.manage_inventory ? Math.max(0, Number(v.inventory_quantity ?? 0)) : null
      out.push({
        id: v?.id ?? p.id, group_id: p.id,
        title: strip(`${loc(o.locale, p.title, p.metadata?.title_ar)}${vs.length > 1 && v?.title ? ` - ${v.title}` : ""}`).slice(0, 150),
        description: strip(loc(o.locale, p.description, p.metadata?.description_ar) || loc(o.locale, p.title, p.metadata?.title_ar)).slice(0, 5000),
        link: `${o.origin}/products/${p.handle}${vs.length > 1 && v ? `?variant=${v.id}` : ""}`,
        image: images[0] ?? null, images,
        price: v?.calculated_price?.calculated_amount ?? null, currency: String(v?.calculated_price?.currency_code ?? o.currency).toUpperCase(),
        availability: qty === null || qty > 0 ? "in_stock" : "out_of_stock", brand: o.brand,
        category: p.categories?.[0] ? loc(o.locale, p.categories[0].name, p.categories[0].metadata?.name_ar) : null,
        sku: v?.sku ?? null, variant_title: vs.length > 1 ? v?.title ?? null : null, inventory: qty,
      })
    }
  }
  return out.filter((i) => i.price !== null && i.image)
}

const amount = (n: number, cur: string) => `${n.toFixed(["BHD", "KWD", "OMR", "JOD"].includes(cur) ? 3 : 2)} ${cur}`

export function googleFeed(items: FeedItem[], o: { title: string; origin: string }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>${esc(o.title)}</title><link>${esc(o.origin)}</link><description>${esc(o.title)} products</description>
${items.map((i) => `<item><g:id>${esc(i.id)}</g:id><g:item_group_id>${esc(i.group_id)}</g:item_group_id><g:title>${esc(i.title)}</g:title><g:description>${esc(i.description)}</g:description><g:link>${esc(i.link)}</g:link><g:image_link>${esc(i.image)}</g:image_link>${i.images.slice(1, 10).map((x) => `<g:additional_image_link>${esc(x)}</g:additional_image_link>`).join("")}<g:availability>${i.availability}</g:availability><g:price>${amount(i.price!, i.currency)}</g:price><g:condition>new</g:condition><g:brand>${esc(i.brand)}</g:brand>${i.sku ? `<g:mpn>${esc(i.sku)}</g:mpn>` : "<g:identifier_exists>no</g:identifier_exists>"}${i.category ? `<g:product_type>${esc(i.category)}</g:product_type>` : ""}</item>`).join("\n")}
</channel></rss>`
}

/** ACP-style product feed (field names from the Agentic Commerce Protocol product feed specification). */
export function acpFeed(items: FeedItem[], o: { seller: string; origin: string; checkout: boolean }) {
  return {
    format: "acp-product-feed", note: "Sedra product feed in Agentic Commerce Protocol field names. Agentic checkout is not enabled.",
    seller_name: o.seller, seller_url: o.origin, generated_at: new Date().toISOString(),
    products: items.map((i) => ({
      id: i.id, item_group_id: i.group_id, title: i.title, description: i.description, link: i.link, image_link: i.image, additional_image_link: i.images.slice(1),
      price: amount(i.price!, i.currency), availability: i.availability, inventory_quantity: i.inventory, condition: "new", brand: i.brand, product_category: i.category, mpn: i.sku,
      variant_title: i.variant_title, seller_name: o.seller, seller_url: o.origin, enable_search: true, enable_checkout: o.checkout,
    })),
  }
}
