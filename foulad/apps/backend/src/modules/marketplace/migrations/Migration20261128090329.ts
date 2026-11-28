import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128090329 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_vendor_order" drop constraint if exists "foulad_vendor_order_order_id_vendor_id_unique";`);
    this.addSql(`alter table if exists "foulad_vendor" drop constraint if exists "foulad_vendor_tenant_id_handle_unique";`);
    this.addSql(`create table if not exists "foulad_vendor" ("id" text not null, "tenant_id" text not null, "handle" text not null, "name" text not null, "name_ar" text null, "status" text check ("status" in ('active', 'suspended')) not null default 'active', "commission_rate" integer not null default 10, "contact_email" text null, "phone" text null, "commercial_registration" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_vendor_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_vendor_tenant_id" ON "foulad_vendor" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_vendor_deleted_at" ON "foulad_vendor" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_vendor_tenant_id_handle_unique" ON "foulad_vendor" ("tenant_id", "handle") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_vendor_order" ("id" text not null, "tenant_id" text not null, "vendor_id" text not null, "order_id" text not null, "item_ids" jsonb not null, "currency_code" text not null, "subtotal" numeric not null, "commission" numeric not null, "payout" numeric not null, "status" text check ("status" in ('open', 'fulfilled', 'canceled')) not null default 'open', "raw_subtotal" jsonb not null, "raw_commission" jsonb not null, "raw_payout" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_vendor_order_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_vendor_order_tenant_id" ON "foulad_vendor_order" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_vendor_order_vendor_id" ON "foulad_vendor_order" ("vendor_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_vendor_order_order_id" ON "foulad_vendor_order" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_vendor_order_deleted_at" ON "foulad_vendor_order" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_vendor_order_order_id_vendor_id_unique" ON "foulad_vendor_order" ("order_id", "vendor_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_vendor" cascade;`);

    this.addSql(`drop table if exists "foulad_vendor_order" cascade;`);
  }

}
