import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { AUDIT_COLUMNS, auditColumn, auditSql, type ColumnAudit } from "../lib/foulad/amount-audit"

/**
 * READ-ONLY audit: counts stored money amounts that have more decimals than their currency allows (BHD 3, SAR 2 ...),
 * per table and column. It runs every query in a read-only transaction and changes nothing: no rounding, no rewrite.
 *
 *   npx medusa exec ./src/scripts/audit-amount-precision.ts
 *
 * Prints one JSON line per column and a summary. A table that does not exist in this database is reported as skipped.
 */
export default async function auditAmountPrecision({ container }: ExecArgs) {
  const logger = container.resolve("logger")
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const results: ColumnAudit[] = []
  const skipped: { table: string; column: string; reason: string }[] = []
  for (const col of AUDIT_COLUMNS) {
    try {
      const rows = await pg.transaction(async (trx: any) => {
        await trx.raw("set transaction read only")
        return (await trx.raw(auditSql(col))).rows
      })
      const r = auditColumn(col, rows)
      results.push(r)
      logger.info(`[sedra] amount-precision ${JSON.stringify(r)}`)
    } catch (e: any) {
      skipped.push({ table: col.table, column: col.column, reason: String(e?.message ?? e).slice(0, 160) })
    }
  }
  const over = results.reduce((s, r) => s + r.over_precision, 0)
  logger.info(`[sedra] amount-precision summary ${JSON.stringify({ columns_checked: results.length, amounts_checked: results.reduce((s, r) => s + r.total, 0), over_precision: over, columns_over: results.filter((r) => r.over_precision).map((r) => `${r.table}.${r.column}`), skipped })}`)
}
