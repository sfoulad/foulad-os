import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Gateway audit events recorded "once" (payment_checked, gateway_return, webhook_received, …) carry a dedupe_key.
 * This partial unique index makes that atomic under concurrent requests (the application check alone is not).
 * Expression indexes on jsonb cannot be declared in the data model, so this migration is written by hand.
 * Events without a dedupe_key (all events written before this change) are not affected.
 */
export class Migration20261129210000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_merchant_payment_event_dedupe_unique" ON "foulad_merchant_payment_event" ("account_id", "kind", ((detail->>'session_id')), ((detail->>'dedupe_key'))) WHERE deleted_at IS NULL AND (detail->>'dedupe_key') IS NOT NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`DROP INDEX IF EXISTS "IDX_foulad_merchant_payment_event_dedupe_unique";`);
  }

}
