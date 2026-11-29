import { model } from "@medusajs/framework/utils"

/**
 * Outbox and delivery log of one event to one webhook. `event_id` is stable across retries (receivers deduplicate
 * on the webhook-id header); the unique index makes enqueueing idempotent.
 */
export const AppDelivery = model
  .define("foulad_app_delivery", {
    id: model.id({ prefix: "apdl" }).primaryKey(),
    tenant_id: model.text().index(),
    installation_id: model.text().index(),
    webhook_id: model.text().index(),
    event: model.text(),
    event_id: model.text(),
    payload: model.json(),
    status: model.enum(["pending", "succeeded", "failed", "dead", "cancelled"]).default("pending"),
    attempts: model.number().default(0),
    next_attempt_at: model.dateTime().nullable(),
    last_status_code: model.number().nullable(),
    last_error: model.text().nullable(),
    delivered_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["webhook_id", "event_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["status", "next_attempt_at"] },
  ])
