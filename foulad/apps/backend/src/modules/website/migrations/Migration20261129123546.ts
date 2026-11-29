import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129123546 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_media_asset" drop constraint if exists "foulad_media_asset_tenant_id_sha256_unique";`);
    this.addSql(`create table if not exists "foulad_media_asset" ("id" text not null, "tenant_id" text not null, "sha256" text not null, "url" text not null, "content_type" text not null, "width" integer null, "height" integer null, "bytes" integer not null, "total_bytes" integer not null, "variants" jsonb null, "alt" jsonb null, "title" text null, "tags" jsonb null, "source" text not null default 'upload', "source_url" text null, "uploaded_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_media_asset_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_media_asset_tenant_id" ON "foulad_media_asset" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_media_asset_deleted_at" ON "foulad_media_asset" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_media_asset_tenant_id_sha256_unique" ON "foulad_media_asset" ("tenant_id", "sha256") WHERE deleted_at IS NULL;`);

    this.addSql(`alter table if exists "foulad_website" add column if not exists "draft_changed_by" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_media_asset" cascade;`);

    this.addSql(`alter table if exists "foulad_website" drop column if exists "draft_changed_by";`);
  }

}
