import { model } from "@medusajs/framework/utils"

/**
 * One row per business that has asked for an ERP ledger (ADR 0021). Written lazily, before the business's first
 * financial event. `erp_business_id` is derived once from the tenant id (lib/foulad/erp/business.ts) and never
 * changes: it is the X-Sedra-Business id the ERP gateway sees. Core records the request and its state only; the ERP
 * side creates the site. No row means the state "none".
 */
export const ErpBusiness = model
  .define("foulad_erp_business", {
    id: model.id({ prefix: "erpb" }).primaryKey(),
    tenant_id: model.text().unique(),
    erp_business_id: model.text().unique(),
    state: model.enum(["requested", "provisioning", "ready", "suspended", "failed"]).default("requested"),
    requested_at: model.dateTime(),
    state_changed_at: model.dateTime(),
    /** The ERP site's company name, reported by the ERP side when it is known; sent as `company` in apply_event. */
    erp_company: model.text().nullable(),
    /** A reason code only (never a message from the ERP body). */
    last_error_reason: model.text().nullable(),
  })
