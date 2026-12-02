import { defineSkill } from "../engine"
import { fill, listOf } from "../text"
import type { Breach } from "../types"

const PAGE = 100
const MAX_PAGES = 5

/**
 * Noor (marketing): product content quality (catalogue marketing.product_content_check@1). A published product with
 * no photo or no (or a very short) description opens one episode; the team is told once with a list, and it resolves
 * when the product is fixed, unpublished or deleted. Reads catalog.products.search only: it never edits, writes or
 * publishes a product, and it never invents text (a draft description is a person's act, on screen).
 */
export default defineSkill({
  key: "marketing.product_content_check",
  version: "1.0.0",
  specialist: "marketing",
  kind: "monitor",
  title: { en: "Product content check", ar: "فحص محتوى المنتجات" },
  description: {
    en: "Tells the team once about published products that have no photo or no description, so the shop looks complete. It never edits a product.",
    ar: "يبلّغ الفريق مرة واحدة عن المنتجات المنشورة التي ليس لها صورة أو وصف، ليظهر المتجر مكتملًا. لا يعدّل أي منتج.",
  },
  triggers_text: { en: "Once a day.", ar: "مرة كل يوم." },
  covers: ["marketing.product_content_check@1"],
  params: {
    check_images: { type: "boolean", default: true, label: { en: "Check for a photo", ar: "التحقق من وجود صورة" }, help: { en: "Flags published products without any photo.", ar: "ينبّه إلى المنتجات المنشورة التي لا صورة لها." } },
    check_description: { type: "boolean", default: true, label: { en: "Check for a description", ar: "التحقق من وجود وصف" }, help: { en: "Flags published products with no or a very short description.", ar: "ينبّه إلى المنتجات المنشورة التي لا وصف لها أو وصفها قصير جدًا." } },
    min_description_length: { type: "integer", min: 1, max: 500, default: 30, label: { en: "Shortest description (characters)", ar: "أقصر وصف (أحرف)" }, help: { en: "A description shorter than this counts as missing.", ar: "يُعدّ الوصف الأقصر من هذا العدد ناقصًا." } },
  },
  capabilities: ["catalog.products.search"],
  events: [],
  schedule: { every_minutes: 1440 },
  notify: "managers_and_owners",
  async evaluate(ctx) {
    const minLen = Number(ctx.params.min_description_length)
    const products: any[] = []
    let count = 0
    for (let p = 0; p < MAX_PAGES; p++) {
      const r: any = await ctx.call("catalog.products.search", { status: "published", limit: PAGE, offset: p * PAGE })
      products.push(...(r.products ?? []))
      count = Number(r.count ?? products.length)
      if ((r.products ?? []).length < PAGE) break
    }
    const breaches: Breach[] = []
    for (const p of products) {
      const noImage = !!ctx.params.check_images && !(p.images?.length) && !p.thumbnail
      const noDesc = !!ctx.params.check_description && String(p.description ?? "").trim().length < minLen
      if (!noImage && !noDesc) continue
      breaches.push({
        subject_key: `product_content:${p.id}`, subject_type: "product", subject_id: p.id, severity: "info",
        data: { label: String(p.title ?? p.handle ?? p.id).slice(0, 120), missing_image: noImage, missing_description: noDesc },
      })
    }
    return { breaches, next_check_at: null, decision: { products_checked: products.length, products_total: count, truncated: count > products.length, needing_content: breaches.length } }
  },
  notice(_ctx, kind, eps) {
    if (kind !== "opened") return null
    const names = listOf(eps.map((e: any) => String(e.data?.label ?? e.subject_id)), 4)
    const photo = eps.filter((e: any) => e.data?.missing_image).length
    const desc = eps.filter((e: any) => e.data?.missing_description).length
    return {
      severity: "info",
      title: { en: eps.length === 1 ? "A product needs content" : `${eps.length} products need content`, ar: eps.length === 1 ? "منتج يحتاج إلى محتوى" : `${eps.length} منتجات تحتاج إلى محتوى` },
      body: fill({ en: "{names}. Without a photo: {photo}. Without a description: {desc}.", ar: "{names}. بلا صورة: {photo}. بلا وصف: {desc}." }, { names, photo, desc }),
    }
  },
})
