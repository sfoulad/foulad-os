import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129205943 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_platform_domain" drop constraint if exists "foulad_platform_domain_hostname_unique";`);
    this.addSql(`create table if not exists "foulad_platform_domain" ("id" text not null, "hostname" text not null, "status" text check ("status" in ('planned', 'testing', 'active', 'suspended', 'retired')) not null default 'planned', "is_default" boolean not null default false, "name" jsonb not null, "branding" jsonb null, "countries" jsonb null, "languages" jsonb null, "default_locale" text not null default 'en', "default_theme_id" text null, "membership_mode" text check ("membership_mode" in ('automatic', 'application', 'invite', 'closed')) not null default 'closed', "eligibility" jsonb null, "commercial" jsonb null, "reserved_paths" jsonb null, "reserved_prefixes" jsonb null, "seo" jsonb null, "sort_order" integer not null default 0, "notes" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_platform_domain_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_platform_domain_hostname_unique" ON "foulad_platform_domain" ("hostname") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_platform_domain_deleted_at" ON "foulad_platform_domain" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_platform_domain" cascade;`);
  }

}
