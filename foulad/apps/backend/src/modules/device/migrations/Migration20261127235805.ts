import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261127235805 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_device_event" drop constraint if exists "foulad_device_event_device_id_nonce_unique";`);
    this.addSql(`alter table if exists "foulad_device" drop constraint if exists "foulad_device_key_prefix_unique";`);
    this.addSql(`alter table if exists "foulad_device" drop constraint if exists "foulad_device_code_unique";`);
    this.addSql(`create table if not exists "foulad_device" ("id" text not null, "tenant_id" text not null, "code" text not null, "name" text not null, "kind" text check ("kind" in ('vending_machine', 'kiosk', 'pos')) not null default 'vending_machine', "stock_location_id" text not null, "sales_channel_id" text not null, "region_id" text not null, "key_prefix" text not null, "key_hash" text not null, "status" text check ("status" in ('active', 'maintenance', 'disabled')) not null default 'active', "last_seen_at" timestamptz null, "telemetry" jsonb null, "config" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_device_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_device_tenant_id" ON "foulad_device" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_device_code_unique" ON "foulad_device" ("code") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_device_key_prefix_unique" ON "foulad_device" ("key_prefix") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_device_deleted_at" ON "foulad_device" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_device_event" ("id" text not null, "device_id" text not null, "tenant_id" text not null, "type" text not null, "nonce" text not null, "payload" jsonb null, "vend_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_device_event_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_device_event_device_id" ON "foulad_device_event" ("device_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_device_event_deleted_at" ON "foulad_device_event" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_device_event_device_id_nonce_unique" ON "foulad_device_event" ("device_id", "nonce") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_vend_transaction" ("id" text not null, "device_id" text not null, "tenant_id" text not null, "cart_id" text null, "order_id" text null, "status" text check ("status" in ('created', 'paid', 'dispensed', 'dispense_failed', 'refund_requested', 'refunded', 'cancelled')) not null default 'created', "items" jsonb not null, "amount" numeric null, "currency_code" text not null, "payment_reference" text null, "failure_reason" text null, "raw_amount" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_vend_transaction_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_vend_transaction_device_id" ON "foulad_vend_transaction" ("device_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_vend_transaction_deleted_at" ON "foulad_vend_transaction" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_device" cascade;`);

    this.addSql(`drop table if exists "foulad_device_event" cascade;`);

    this.addSql(`drop table if exists "foulad_vend_transaction" cascade;`);
  }

}
