import type { MedusaContainer } from "@medusajs/framework/types"
import { withHeartbeat } from "../lib/foulad/jobs"
import { processExpiries } from "../lib/foulad/onboarding/verification"

/**
 * Daily licence expiry processing at 06:00 Asia/Bahrain (03:00 UTC): advance notices, expiring_soon and expired
 * states, legal grace periods, and registry rechecks where authorized access exists (restores renewed businesses).
 */
export default async function verificationExpiry(container: MedusaContainer) {
  await withHeartbeat(container, "verification-expiry", () => processExpiries(container))
}

export const config = { name: "sedra-verification-expiry", schedule: "0 3 * * *" }
