import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128151007 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_plan" drop constraint if exists "foulad_plan_code_version_unique";`);
    this.addSql(`alter table if exists "foulad_business_module" drop constraint if exists "foulad_business_module_tenant_id_module_id_unique";`);
    this.addSql(`create table if not exists "foulad_business_module" ("id" text not null, "tenant_id" text not null, "module_id" text not null, "status" text check ("status" in ('enabled', 'disabled')) not null default 'enabled', "config" jsonb null, "enabled_at" timestamptz null, "disabled_at" timestamptz null, "changed_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_business_module_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_module_tenant_id" ON "foulad_business_module" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_module_module_id" ON "foulad_business_module" ("module_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_business_module_deleted_at" ON "foulad_business_module" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_business_module_tenant_id_module_id_unique" ON "foulad_business_module" ("tenant_id", "module_id") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_entitlement_override" ("id" text not null, "tenant_id" text not null, "key" text not null, "value" jsonb not null, "reason" text not null, "granted_by" text not null, "expires_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_entitlement_override_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_entitlement_override_tenant_id" ON "foulad_entitlement_override" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_entitlement_override_deleted_at" ON "foulad_entitlement_override" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_plan" ("id" text not null, "code" text not null, "version" integer not null default 1, "name" text not null, "description" text null, "status" text check ("status" in ('active', 'retired')) not null default 'active', "is_default" boolean not null default false, "entitlements" jsonb not null, "prices" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_plan_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_plan_code" ON "foulad_plan" ("code") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_plan_deleted_at" ON "foulad_plan" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_plan_code_version_unique" ON "foulad_plan" ("code", "version") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_business_module" cascade;`);

    this.addSql(`drop table if exists "foulad_entitlement_override" cascade;`);

    this.addSql(`drop table if exists "foulad_plan" cascade;`);
  }

}
