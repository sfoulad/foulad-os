import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129110914 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_payment_record" drop constraint if exists "foulad_payment_record_tenant_id_method_reference_unique";`);
    this.addSql(`alter table if exists "foulad_payment_record" drop constraint if exists "foulad_payment_record_tenant_id_idempotency_key_unique";`);
    this.addSql(`create table if not exists "foulad_payment_attachment" ("id" text not null, "tenant_id" text not null, "content_type" text not null, "size" integer not null, "filename" text null, "sha256" text not null, "data_base64" text not null, "uploaded_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_payment_attachment_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_payment_attachment_tenant_id" ON "foulad_payment_attachment" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_payment_attachment_deleted_at" ON "foulad_payment_attachment" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_payment_record" ("id" text not null, "tenant_id" text not null, "target_type" text check ("target_type" in ('order', 'booking')) not null, "target_id" text not null, "kind" text check ("kind" in ('payment', 'refund', 'reversal')) not null, "method" text not null, "amount" numeric not null, "currency_code" text not null, "received_at" timestamptz not null, "reference" text null, "note" text null, "source" text not null default 'manual', "recorded_by" text not null, "recorded_by_name" text null, "reverses_id" text null, "reversed_by_id" text null, "confirmed_at" timestamptz null, "confirmed_by" text null, "medusa_payment_id" text null, "medusa_capture_id" text null, "medusa_refund_id" text null, "attachment_id" text null, "idempotency_key" text null, "raw_amount" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_payment_record_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_payment_record_tenant_id" ON "foulad_payment_record" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_payment_record_target_id" ON "foulad_payment_record" ("target_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_payment_record_deleted_at" ON "foulad_payment_record" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_payment_record_tenant_id_idempotency_key_unique" ON "foulad_payment_record" ("tenant_id", "idempotency_key") WHERE deleted_at IS NULL AND idempotency_key IS NOT NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_payment_record_tenant_id_method_reference_unique" ON "foulad_payment_record" ("tenant_id", "method", "reference") WHERE deleted_at IS NULL AND reference IS NOT NULL AND kind = 'payment' AND reversed_by_id IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_payment_attachment" cascade;`);

    this.addSql(`drop table if exists "foulad_payment_record" cascade;`);
  }

}
