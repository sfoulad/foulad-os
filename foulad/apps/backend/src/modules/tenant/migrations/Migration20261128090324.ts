import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128090324 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_tenant" add column if not exists "mode" text check ("mode" in ('single', 'marketplace')) not null default 'single';`);

    this.addSql(`alter table if exists "foulad_tenant_member" add column if not exists "vendor_id" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "foulad_tenant" drop column if exists "mode";`);

    this.addSql(`alter table if exists "foulad_tenant_member" drop column if exists "vendor_id";`);
  }

}
