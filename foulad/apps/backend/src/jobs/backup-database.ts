import type { MedusaContainer } from "@medusajs/framework/types"
import { backupConfigured, runBackup } from "../lib/foulad/backup"
import { withHeartbeat } from "../lib/foulad/jobs"

/** Nightly encrypted logical backup at 02:30 Asia/Bahrain (23:30 UTC). */
export default async function backupDatabase(container: MedusaContainer) {
  if (!backupConfigured()) return
  await withHeartbeat(container, "database-backup", runBackup)
}

export const config = { name: "foulad-database-backup", schedule: "30 23 * * *" }
