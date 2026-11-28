import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128201224 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_plan" add column if not exists "classification" text null, add column if not exists "display_name" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "foulad_plan" drop column if exists "classification", drop column if exists "display_name";`);
  }

}
