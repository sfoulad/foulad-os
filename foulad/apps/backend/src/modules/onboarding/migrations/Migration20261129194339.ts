import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261129194339 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_business_verification" add column if not exists "registry_override" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "foulad_business_verification" drop column if exists "registry_override";`);
  }

}
