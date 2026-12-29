import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Nightly updates of dedicated servers: how long JYT's main server ran a version, and how each update ended. */
export class Migration20261229234500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "main_build_run" ("id" text not null, "commit" text not null, "started_at" timestamptz not null, "last_seen_at" timestamptz not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "main_build_run_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_main_build_run_deleted_at" ON "main_build_run" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "link_server" add column if not exists "last_update" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "main_build_run" cascade;`);
    this.addSql(`alter table if exists "link_server" drop column if exists "last_update";`);
  }

}
