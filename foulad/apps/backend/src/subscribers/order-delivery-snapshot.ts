import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { snapshotOrderDelivery } from "../lib/foulad/address/delivery"

/** Immutable delivery address snapshot (SedraAddress v1) on every new order; never overwritten afterwards. */
export default async function orderDeliverySnapshot({ event, container }: SubscriberArgs<{ id: string }>) {
  try {
    await snapshotOrderDelivery(container, event.data.id)
  } catch (e: any) {
    container.resolve("logger").warn(`[sedra] delivery snapshot for ${event.data.id}: ${e?.message ?? e}`)
  }
}

export const config: SubscriberConfig = { event: "order.placed" }
