import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128151042 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_tenant" add column if not exists "industry" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "foulad_tenant" drop column if exists "industry";`);
  }

}
