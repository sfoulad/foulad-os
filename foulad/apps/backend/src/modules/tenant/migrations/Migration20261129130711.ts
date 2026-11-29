import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129130711 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_wishlist_item" drop constraint if exists "foulad_wishlist_item_customer_id_tenant_id_product_id_unique";`);
    this.addSql(`create table if not exists "foulad_wishlist_item" ("id" text not null, "customer_id" text not null, "tenant_id" text not null, "product_id" text not null, "variant_id" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_wishlist_item_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_wishlist_item_customer_id" ON "foulad_wishlist_item" ("customer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_wishlist_item_tenant_id" ON "foulad_wishlist_item" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_wishlist_item_deleted_at" ON "foulad_wishlist_item" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_wishlist_item_customer_id_tenant_id_product_id_unique" ON "foulad_wishlist_item" ("customer_id", "tenant_id", "product_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_wishlist_item" cascade;`);
  }

}
