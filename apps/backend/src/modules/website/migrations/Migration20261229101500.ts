import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Store sign-ups: one row per (website, email) left in a store's sign-up box.
 */
export class Migration20261229101500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "website_signup" ("id" text not null, "website_id" text not null, "email" text not null, "status" text check ("status" in ('subscribed', 'unsubscribed')) not null default 'subscribed', "source" text not null default 'home_signup', "interest" text null, "page_url" text null, "signup_count" integer not null default 1, "last_signup_at" timestamptz not null, "unsubscribed_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "website_signup_pkey" primary key ("id"));`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_website_signup_deleted_at" ON "website_signup" ("deleted_at") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_website_signup_website_email" ON "website_signup" ("website_id", "email") WHERE deleted_at IS NULL;`
    )
    this.addSql(
      `CREATE INDEX IF NOT EXISTS "IDX_website_signup_website_created" ON "website_signup" ("website_id", "created_at") WHERE deleted_at IS NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "website_signup" cascade;`)
  }
}
