import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128203120 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_customer_relationship" drop constraint if exists "foulad_customer_relationship_tenant_id_customer_id_unique";`);
    this.addSql(`create table if not exists "foulad_customer_relationship" ("id" text not null, "tenant_id" text not null, "customer_id" text not null, "status" text check ("status" in ('active', 'blocked', 'erased')) not null default 'active', "notes" text null, "marketing_consent" boolean not null default false, "consent_updated_at" timestamptz null, "consent_source" text null, "communication_preferences" jsonb null, "loyalty" jsonb null, "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_customer_relationship_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_customer_relationship_tenant_id" ON "foulad_customer_relationship" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_customer_relationship_customer_id" ON "foulad_customer_relationship" ("customer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_customer_relationship_deleted_at" ON "foulad_customer_relationship" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_customer_relationship_tenant_id_customer_id_unique" ON "foulad_customer_relationship" ("tenant_id", "customer_id") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_customer_relationship" cascade;`);
  }

}
