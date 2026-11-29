import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129165655 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_location_share" drop constraint if exists "foulad_location_share_token_hash_unique";`);
    this.addSql(`alter table if exists "foulad_geo_building" drop constraint if exists "foulad_geo_building_country_code_key_unique";`);
    this.addSql(`alter table if exists "foulad_geo_area" drop constraint if exists "foulad_geo_area_country_code_unit_code_unique";`);
    this.addSql(`alter table if exists "foulad_address_schema" drop constraint if exists "foulad_address_schema_country_code_unique";`);
    this.addSql(`create table if not exists "foulad_address_schema" ("id" text not null, "country_code" text not null, "schema" jsonb not null, "updated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_address_schema_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_address_schema_country_code_unique" ON "foulad_address_schema" ("country_code") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_address_schema_deleted_at" ON "foulad_address_schema" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_geo_area" ("id" text not null, "country_code" text not null, "unit" text not null default 'block', "code" text not null, "area_name" text null, "area_name_ar" text null, "region" text null, "region_ar" text null, "lat" real null, "lng" real null, "radius_m" integer null, "evidence_points" integer not null default 0, "source" text not null, "source_extracted_at" timestamptz null, "curated_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_geo_area_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_geo_area_deleted_at" ON "foulad_geo_area" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_geo_area_country_code_unit_code_unique" ON "foulad_geo_area" ("country_code", "unit", "code") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_geo_building" ("id" text not null, "country_code" text not null, "key" text not null, "lat" real not null, "lng" real not null, "confirmations" integer not null default 1, "status" text check ("status" in ('single', 'confirmed', 'official', 'disputed')) not null default 'single', "source" text not null, "last_confirmed_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_geo_building_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_geo_building_deleted_at" ON "foulad_geo_building" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_geo_building_country_code_key_unique" ON "foulad_geo_building" ("country_code", "key") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "foulad_location_share" ("id" text not null, "token_hash" text not null, "tenant_id" text not null, "order_id" text not null, "include_contact" boolean not null default false, "created_by" text not null, "expires_at" timestamptz not null, "revoked_at" timestamptz null, "views" integer not null default 0, "last_viewed_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_location_share_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_location_share_token_hash_unique" ON "foulad_location_share" ("token_hash") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_location_share_tenant_id" ON "foulad_location_share" ("tenant_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_location_share_order_id" ON "foulad_location_share" ("order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_location_share_deleted_at" ON "foulad_location_share" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_address_schema" cascade;`);

    this.addSql(`drop table if exists "foulad_geo_area" cascade;`);

    this.addSql(`drop table if exists "foulad_geo_building" cascade;`);

    this.addSql(`drop table if exists "foulad_location_share" cascade;`);
  }

}
