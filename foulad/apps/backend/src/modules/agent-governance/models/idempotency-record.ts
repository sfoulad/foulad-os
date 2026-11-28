import { model } from "@medusajs/framework/utils"

/** Stores the first response for (actor, idempotency key) so retries never repeat writes. */
export const IdempotencyRecord = model
  .define("foulad_idempotency_record", {
    id: model.id({ prefix: "idem" }).primaryKey(),
    actor_id: model.text(),
    key: model.text(),
    capability: model.text(),
    request_hash: model.text(),
    response: model.json().nullable(),
  })
  .indexes([{ on: ["actor_id", "key"], unique: true }])
