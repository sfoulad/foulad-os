import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { sendError } from "../../../../lib/foulad/http"
import { TenantScope } from "../../../../lib/foulad/scope"
import { searchProducts } from "../../../../lib/foulad/search"
import { storeTenant } from "../_tenant"

/** Most products one business can have searched at once; a larger catalog is cut here (newest first) and says so. */
export const SEARCH_CATALOG_CAP = 2000

/**
 * GET /store/sedra/search?q=&category_id= (additive, D16 criterion 1): the ids of this business's published products
 * that match `q` in Arabic or English, best first, and their count. Tenant-scoped through the publishable key's
 * business (TenantScope.productIds); prices, stock, sorting and paging stay with the storefront and Medusa's own
 * product read, which apply the region, the sales channel and live availability to these ids.
 *
 * 200 `{ product_ids, count, truncated }`. Reason codes: none new (a missing or unknown key is the usual 404 / 403).
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  try {
    const { tenant } = await storeTenant(req)
    const q = String(req.query.q ?? "").slice(0, 100)
    const categoryId = typeof req.query.category_id === "string" && req.query.category_id ? req.query.category_id : undefined
    const ids = await TenantScope.productIds(req.scope, tenant.id)
    let products: any[] = []
    if (ids.length) {
      const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "product",
        fields: ["id", "title", "handle", "description", "metadata", "created_at", "categories.id", "variants.sku"],
        filters: { id: ids, status: "published" },
        pagination: { take: SEARCH_CATALOG_CAP, order: { created_at: "DESC" } },
      })
      products = data
    }
    const matched = searchProducts(products, q, { categoryId })
    res.setHeader("Cache-Control", "private, max-age=30")
    // Targeted at the Sedra storefront edge cache (keys carry the publishable key and the query); shared caches stay excluded by `private`.
    res.setHeader("Sedra-Edge-Cache-Control", "max-age=30")
    res.setHeader("Vary", "x-publishable-api-key")
    res.json({ product_ids: matched.map((p) => p.id), count: matched.length, truncated: ids.length > SEARCH_CATALOG_CAP })
  } catch (e) {
    sendError(res, e)
  }
}
