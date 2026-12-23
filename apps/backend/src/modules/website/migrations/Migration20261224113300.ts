import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Store shell versions (#3033): one row per saved version of a store's shell,
 * and the number of the live one on the website.
 */
export class Migration20261224113300 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "website_shell_version" ("id" text not null, "website_id" text not null, "version" integer not null, "based_on" integer null, "status" text check ("status" in ('draft', 'published')) not null default 'draft', "source" text check ("source" in ('ops', 'restore', 'converted', 'legacy_theme')) not null default 'ops', "author" text check ("author" in ('partner', 'assistant', 'admin')) not null default 'partner', "note" text null, "restored_from" integer null, "ops" jsonb null, "doc" jsonb not null, "theme_hash" text null, "published_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "website_shell_version_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_website_shell_version_deleted_at" ON "website_shell_version" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_website_shell_version_website_version" ON "website_shell_version" ("website_id", "version") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `alter table if exists "website" add column if not exists "published_shell_version" integer null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "website" drop column if exists "published_shell_version";`)
    this.addSql(`drop table if exists "website_shell_version" cascade;`)
  }
}
