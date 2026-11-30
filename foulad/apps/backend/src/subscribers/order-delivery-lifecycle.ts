import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { contributeFromFulfilledOrder, revokeOrderShares } from "../lib/foulad/address/delivery"

/**
 * Delivery lifecycle for Sedra Address Intelligence:
 *  - order.fulfillment_created / delivery.created: the building cache learns the delivered location (delivery only,
 *    signed complete address, once per order and per customer and building).
 *  - delivery.created / order.canceled: shared location links of the order stop working. Links stay valid between
 *    fulfilment and delivery, which is when a courier uses them.
 */
async function orderOfFulfillment(container: any, fulfillmentId: string) {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order_fulfillment", fields: ["order_id"], filters: { fulfillment_id: fulfillmentId } }).catch(() => ({ data: [] }))
  return (data as any[])[0]?.order_id ?? null
}

export default async function orderDeliveryLifecycle({ event, container }: SubscriberArgs<{ id?: string; order_id?: string }>) {
  const log = container.resolve("logger")
  try {
    const orderId = event.name === "delivery.created" ? await orderOfFulfillment(container, String(event.data.id)) : (event.data.order_id ?? event.data.id)
    if (!orderId) return
    if (event.name === "order.canceled" || event.name === "delivery.created") await revokeOrderShares(container, orderId)
    if (event.name === "order.fulfillment_created" || event.name === "delivery.created") await contributeFromFulfilledOrder(container, orderId)
  } catch (e: any) {
    log.warn(`[sedra] delivery lifecycle ${event.name}: ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = { event: ["order.fulfillment_created", "delivery.created", "order.canceled"] }
