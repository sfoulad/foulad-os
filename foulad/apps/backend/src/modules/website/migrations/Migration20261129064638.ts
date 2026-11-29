import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129064638 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_website" drop constraint if exists "foulad_website_address_unique";`);
    this.addSql(`alter table if exists "foulad_website" add column if not exists "address" text null, add column if not exists "address_aliases" jsonb null;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_website_address_unique" ON "foulad_website" ("address") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_foulad_website_address_unique";`);
    this.addSql(`alter table if exists "foulad_website" drop column if exists "address", drop column if exists "address_aliases";`);
  }

}
