import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getOrdersListWorkflow } from "@medusajs/medusa/core-flows"
import { sendError } from "../../../../lib/foulad/http"
import { storeTenant } from "../_tenant"

const FIELDS = ["id", "display_id", "status", "created_at", "currency_code", "total", "payment_status", "fulfillment_status", "items.id", "items.title", "items.quantity", "items.unit_price", "items.thumbnail"]

/** GET /store/foulad/orders — the logged-in customer's orders at THIS storefront only. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  try {
    const { salesChannelIds } = await storeTenant(req)
    const { result } = await getOrdersListWorkflow(req.scope).run({
      input: { fields: FIELDS, variables: { filters: { customer_id: req.auth_context.actor_id, sales_channel_id: salesChannelIds, is_draft_order: false }, take: 50, skip: 0, order: { created_at: "DESC" } } },
    })
    const rows = (result as any).rows ?? result
    res.json({ orders: rows.map((o: any) => ({ id: o.id, display_id: o.display_id, status: o.status, created_at: o.created_at, currency_code: o.currency_code, total: Number(o.total), payment_status: o.payment_status, fulfillment_status: o.fulfillment_status, items: (o.items ?? []).map((i: any) => ({ title: i.title, quantity: Number(i.quantity), unit_price: Number(i.unit_price), thumbnail: i.thumbnail })) })) })
  } catch (e) {
    sendError(res, e)
  }
}
