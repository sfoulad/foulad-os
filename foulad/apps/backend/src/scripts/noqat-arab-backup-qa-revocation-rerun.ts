import type { ExecArgs } from "@medusajs/framework/types"
import noqatArabBackupQaRevocation from "../migration-scripts/noqat-arab-backup-qa-revocation"

/**
 * Manual re-run of the run-once predeploy script migration-scripts/noqat-arab-backup-qa-revocation.ts, with the same
 * logic, scope bound and log lines. Idempotent. `--dry-run` plans in a read-only transaction and changes nothing.
 *   npx medusa exec ./src/scripts/noqat-arab-backup-qa-revocation-rerun.ts [--dry-run]
 */
export default async function noqatArabBackupQaRevocationRerun({ container, args }: ExecArgs) {
  await noqatArabBackupQaRevocation({ container } as any, { dryRun: (args ?? []).includes("--dry-run") })
}
