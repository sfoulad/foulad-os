import type { MedusaContainer } from "@medusajs/framework/types"
import { withHeartbeat } from "../lib/foulad/jobs"
import { expireHolds } from "../lib/foulad/booking/engine"

/** Releases booking holds that were not confirmed in time, so abandoned checkouts never block slots. */
export default async function bookingHolds(container: MedusaContainer) {
  await withHeartbeat(container, "booking-holds", async () => expireHolds(container))
}

export const config = { name: "sedra-booking-holds", schedule: "* * * * *" }
