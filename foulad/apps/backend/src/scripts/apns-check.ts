import type { ExecArgs } from "@medusajs/framework/types"
import { apnsSelfCheck, pushConfigured } from "../lib/foulad/push"

/** npx medusa exec ./src/scripts/apns-check.js — verifies APNs credentials without a real device. Prints no secrets. */
export default async function apnsCheck({ container }: ExecArgs) {
  const logger = container.resolve("logger")
  if (!pushConfigured()) return logger.info("[sedra] APNs not configured")
  const r = await apnsSelfCheck()
  for (const [host, v] of Object.entries(r)) {
    const verdict = v.status === 400 && v.reason === "BadDeviceToken" ? "KEY ACCEPTED" : v.status === 403 ? "KEY REJECTED" : "UNEXPECTED"
    logger.info(`[sedra] APNs ${host}: HTTP ${v.status} ${v.reason ?? ""} -> ${verdict}`)
  }
}
