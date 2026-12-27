import { Migration } from "@mikro-orm/migrations";

/** #3090 — a dedicated store's JYT network switches. Additive, re-runnable. */
export class Migration20261227140000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "jyt_network_setting" ("id" text not null, "share_products" boolean not null default false, "report_sales" boolean not null default true, "status_sent_at" timestamptz null, "status_sent_hash" text null, "shared_at" timestamptz null, "shared_hash" text null, "shared_count" integer null, "withdrawn_at" timestamptz null, "last_error" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "jyt_network_setting_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_jyt_network_setting_deleted_at" ON "jyt_network_setting" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "jyt_network_setting" cascade;`);
  }

}
