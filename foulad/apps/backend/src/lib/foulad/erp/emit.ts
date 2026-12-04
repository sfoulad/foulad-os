import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TenantScope } from "../scope"
import { vatRegistrationOf } from "../vat"
import { ORDER_FIELDS, PAYMENT_FIELDS, buildCapturedEvent, buildInvoicedEvent, capturedEventId, invoicedEventId } from "./events"
import { actorFrom, enqueueErpEvent, erpEligible, erpSyncEnabled, type EnqueueResult } from "./outbox"

/**
 * Emitters called by the subscribers right after the commerce event (ADR 0021). The tenant is always derived from
 * server data (the order's sales channel), never from client input. Logs carry ids and reason codes only.
 */
const log = (c: any) => c.resolve("logger")

export async function emitOrderInvoiced(c: any, orderId: string, correlationId: string | null = null, env: NodeJS.ProcessEnv = process.env): Promise<EnqueueResult> {
  if (!erpSyncEnabled(env)) return { status: "skipped", reason: "disabled" }
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [order] } = await query.graph({ entity: "order", fields: ORDER_FIELDS, filters: { id: orderId } })
  if (!order?.sales_channel_id) return { status: "skipped", reason: "order_not_found" }
  const tenantId = await TenantScope.tenantOfSalesChannel(c, order.sales_channel_id)
  if (!tenantId) return { status: "skipped", reason: "no_tenant" }
  const gate = await erpEligible(c, tenantId, env)
  if (!gate.ok) return { status: "skipped", reason: gate.reason }
  const built = buildInvoicedEvent(order, { timeZone: gate.tenant.timezone, vatRegistered: vatRegistrationOf(gate.tenant).registered })
  const r = await enqueueErpEvent(c, {
    tenantId, type: "order.invoiced", eventId: invoicedEventId(order.id), sourceId: order.id,
    event: built.ok ? built.event : null, failure: built.ok ? undefined : built.reason,
    actor: actorFrom(order.metadata?.created_by, correlationId ?? order.id),
  }, env)
  if (r.status === "created") log(c).info(`[erp] outbox ${r.row.event_id} ${r.row.status}`)
  return r
}

export async function emitPaymentCaptured(c: any, paymentId: string, correlationId: string | null = null, env: NodeJS.ProcessEnv = process.env): Promise<EnqueueResult> {
  if (!erpSyncEnabled(env)) return { status: "skipped", reason: "disabled" }
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [payment] } = await query.graph({ entity: "payment", fields: PAYMENT_FIELDS, filters: { id: paymentId } })
  if (!payment?.payment_collection_id) return { status: "skipped", reason: "payment_not_found" }
  const { rows } = await c.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `select order_id from order_payment_collection where payment_collection_id = ? and deleted_at is null limit 1`, [payment.payment_collection_id])
  const orderId = rows[0]?.order_id
  // Booking deposits and other collections without an order are not ledger events in phase A (open question).
  if (!orderId) return { status: "skipped", reason: "no_order" }
  const { data: [order] } = await query.graph({ entity: "order", fields: ["id", "sales_channel_id"], filters: { id: orderId } })
  if (!order?.sales_channel_id) return { status: "skipped", reason: "order_not_found" }
  const tenantId = await TenantScope.tenantOfSalesChannel(c, order.sales_channel_id)
  if (!tenantId) return { status: "skipped", reason: "no_tenant" }
  const gate = await erpEligible(c, tenantId, env)
  if (!gate.ok) return { status: "skipped", reason: gate.reason }
  const built = buildCapturedEvent(payment, order.id, { timeZone: gate.tenant.timezone })
  const capturedBy = (payment.captures ?? []).map((x: any) => x.created_by).filter(Boolean).pop()
  const r = await enqueueErpEvent(c, {
    tenantId, type: "payment.captured", eventId: capturedEventId(payment.id), sourceId: payment.id,
    event: built.ok ? built.event : null, failure: built.ok ? undefined : built.reason,
    actor: actorFrom(capturedBy, correlationId ?? payment.id),
  }, env)
  if (r.status === "created") log(c).info(`[erp] outbox ${r.row.event_id} ${r.row.status}`)
  return r
}
