import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128162947 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_marketplace_participation" drop constraint if exists "foulad_marketplace_participation_marketplace_tenant_id_merchant_tenant_id_unique";`);
    this.addSql(`alter table if exists "foulad_marketplace_listing" drop constraint if exists "foulad_marketplace_listing_participation_id_kind_item_id_unique";`);
    this.addSql(`create table if not exists "foulad_marketplace_listing" ("id" text not null, "participation_id" text not null, "marketplace_tenant_id" text not null, "merchant_tenant_id" text not null, "kind" text check ("kind" in ('product', 'service')) not null, "item_id" text not null, "status" text check ("status" in ('pending_review', 'published', 'rejected', 'unpublished')) not null default 'pending_review', "note" text null, "decided_by" text null, "decided_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_marketplace_listing_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_marketplace_listing_participation_id" ON "foulad_marketplace_listing" ("participation_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_marketplace_listing_marketplace_tenant_id" ON "foulad_marketplace_listing" ("marketplace_tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_marketplace_listing_merchant_tenant_id" ON "foulad_marketplace_listing" ("merchant_tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_marketplace_listing_item_id" ON "foulad_marketplace_listing" ("item_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_marketplace_listing_deleted_at" ON "foulad_marketplace_listing" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_marketplace_listing_participation_id_kind_item_id_unique" ON "foulad_marketplace_listing" ("participation_id", "kind", "item_id") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_marketplace_participation" ("id" text not null, "marketplace_tenant_id" text not null, "merchant_tenant_id" text not null, "vendor_id" text null, "status" text check ("status" in ('pending', 'approved', 'rejected', 'suspended', 'withdrawn')) not null default 'pending', "commission_rate" integer null, "note" text null, "requested_by" text not null, "decided_by" text null, "decided_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_marketplace_participation_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_marketplace_participation_marketplace_tenant_id" ON "foulad_marketplace_participation" ("marketplace_tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_marketplace_participation_merchant_tenant_id" ON "foulad_marketplace_participation" ("merchant_tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_marketplace_participation_deleted_at" ON "foulad_marketplace_participation" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_marketplace_participation_marketplace_tenant_id_merchant_tenant_id_unique" ON "foulad_marketplace_participation" ("marketplace_tenant_id", "merchant_tenant_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_marketplace_listing" cascade;`);

    this.addSql(`drop table if exists "foulad_marketplace_participation" cascade;`);
  }

}
