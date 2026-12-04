import { model } from "@medusajs/framework/utils"

/**
 * Durable financial event outbox (ADR 0021). One row per financial fact, keyed by a deterministic `event_id` taken
 * from the source (`ord_<order id>:invoiced`, `pay_<payment id>:captured`), so a re-emitted event never adds a row.
 *
 * Status: pending (waiting for delivery or a retry) -> sent (claimed by the delivery job; a lease in next_attempt_at)
 * -> applied (the ERP answered 2xx with a document name, stored in erp_document) | failed_permanent (dead letter:
 * a permanent refusal, kept for platform admins and for accounting.retry_failed). A row is never deleted by the job.
 * `payload` is the adapter event; it may hold a customer's display name, so it is never logged.
 */
export const ErpOutboxEvent = model
  .define("foulad_erp_outbox", {
    id: model.id({ prefix: "erpo" }).primaryKey(),
    event_id: model.text().unique(),
    tenant_id: model.text().index(),
    /** The business id bound at enqueue time; delivery refuses a row whose tenant now maps to another id. */
    erp_business_id: model.text(),
    type: model.enum(["order.invoiced", "payment.captured"]),
    /** The source record (order or payment id), for support and reconciliation. */
    source_id: model.text(),
    payload: model.json(),
    actor_type: model.enum(["user", "ai", "system"]).default("system"),
    actor_id: model.text().nullable(),
    correlation_id: model.text().nullable(),
    status: model.enum(["pending", "sent", "applied", "failed_permanent"]).default("pending"),
    attempts: model.number().default(0),
    next_attempt_at: model.dateTime(),
    last_error_reason: model.text().nullable(),
    last_http_status: model.number().nullable(),
    erp_document: model.text().nullable(),
    applied_at: model.dateTime().nullable(),
  })
  .indexes([{ name: "IDX_foulad_erp_outbox_due", on: ["status", "next_attempt_at"], where: "deleted_at IS NULL" }])
