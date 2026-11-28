import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261128000148 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "foulad_job_run" drop constraint if exists "foulad_job_run_name_unique";`);
    this.addSql(`create table if not exists "foulad_job_run" ("id" text not null, "name" text not null, "status" text check ("status" in ('running', 'succeeded', 'failed')) not null, "last_started_at" timestamptz not null, "last_finished_at" timestamptz null, "runs" integer not null default 0, "details" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "foulad_job_run_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_foulad_job_run_name_unique" ON "foulad_job_run" ("name") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_foulad_job_run_deleted_at" ON "foulad_job_run" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "foulad_job_run" cascade;`);
  }

}
