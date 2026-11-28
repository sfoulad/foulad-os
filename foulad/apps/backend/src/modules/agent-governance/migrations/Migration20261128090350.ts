import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128090350 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_approval_request" add column if not exists "vendor_id" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "foulad_approval_request" drop column if exists "vendor_id";`);
  }

}
