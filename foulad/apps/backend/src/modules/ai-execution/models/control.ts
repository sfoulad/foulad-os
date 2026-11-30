import { model } from "@medusajs/framework/utils"

/**
 * Platform execution control (one row, key "global"), changed only by the Sedra owner (platform admin). Defaults are
 * closed: disabled, no business allowed, credits unverified. Amounts in usd_e4 (10000 = $1.00).
 */
export const AiExecutionControl = model.define("foulad_ai_execution_control", {
  id: model.id({ prefix: "aictl" }).primaryKey(),
  key: model.text().unique(),
  /** Runtime kill switch. The SEDRA_NATIVE_AI environment variable must also be "enabled". */
  enabled: model.boolean().default(false),
  /** Tenant ids allowed to use native execution; each must also be an internal test business. */
  allowed_tenants: model.json().nullable(),
  /** Owner-verified included credits for the current period; null blocks all execution. */
  period_credit_usd_e4: model.number().nullable(),
  /** Kept unspent below the credits; never less than 20% of them (owner rule). Null means exactly 20%. */
  safety_margin_usd_e4: model.number().nullable(),
  /** Optional platform ceiling below credits minus margin. */
  platform_ceiling_usd_e4: model.number().nullable(),
  /** Default per-business ceiling for the period. */
  tenant_ceiling_usd_e4: model.number().default(50000),
  /** Per-business overrides: { [tenant_id]: usd_e4 }. */
  tenant_ceilings: model.json().nullable(),
  /** Largest single run (worst-case reservation). */
  run_ceiling_usd_e4: model.number().default(10000),
  /** Set automatically before credits run out (or by the owner); cleared only by the owner. */
  suspended_at: model.dateTime().nullable(),
  /** Per-model prices (USD per million tokens) overriding the defaults: { [model]: { input, output, cache_read, cache_write } }. */
  model_prices: model.json().nullable(),
  /** Highest warning threshold already raised in `warned_period` (e.g. 75 = 75% of the ceiling). */
  warned_level: model.number().nullable(),
  warned_period: model.text().nullable(),
  suspended_reason: model.text().nullable(),
  version: model.number().default(1),
  updated_by: model.text().nullable(),
})
