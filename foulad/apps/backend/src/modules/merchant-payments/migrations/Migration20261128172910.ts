import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128172910 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_merchant_payment_account" drop constraint if exists "foulad_merchant_payment_account_tenant_id_provider_mode_unique";`);
    this.addSql(`create table if not exists "foulad_merchant_payment_account" ("id" text not null, "tenant_id" text not null, "provider" text not null, "mode" text check ("mode" in ('sandbox', 'live')) not null default 'sandbox', "status" text check ("status" in ('draft', 'configured', 'verified', 'enabled', 'disabled', 'failed', 'removed')) not null default 'draft', "display_name" text null, "config" jsonb not null, "secret_box" text null, "secret_key_id" text null, "secret_fields" jsonb null, "secrets_updated_at" timestamptz null, "verified_at" timestamptz null, "enabled_at" timestamptz null, "last_error" text null, "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_merchant_payment_account_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_merchant_payment_account_tenant_id" ON "foulad_merchant_payment_account" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_merchant_payment_account_deleted_at" ON "foulad_merchant_payment_account" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_merchant_payment_account_tenant_id_provider_mode_unique" ON "foulad_merchant_payment_account" ("tenant_id", "provider", "mode") WHERE deleted_at IS NULL AND status <> 'removed';`);

    this.addSql(`create table if not exists "foulad_merchant_payment_event" ("id" text not null, "tenant_id" text not null, "account_id" text not null, "kind" text not null, "actor" text null, "detail" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_merchant_payment_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_merchant_payment_event_tenant_id" ON "foulad_merchant_payment_event" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_merchant_payment_event_account_id" ON "foulad_merchant_payment_event" ("account_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_merchant_payment_event_deleted_at" ON "foulad_merchant_payment_event" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_merchant_payment_account" cascade;`);

    this.addSql(`drop table if exists "foulad_merchant_payment_event" cascade;`);
  }

}
