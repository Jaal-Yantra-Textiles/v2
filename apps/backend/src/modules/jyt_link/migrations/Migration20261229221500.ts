import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** What JYT knows about each partner's dedicated server: its version and how its last calls went. */
export class Migration20261229221500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "link_server" ("id" text not null, "partner_id" text not null, "commit" text null, "built_at" timestamptz null, "link_version" integer null, "sync" jsonb null, "maker_products" integer null, "reported_at" timestamptz null, "last_calls" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "link_server_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_link_server_partner_id_unique" ON "link_server" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_server_deleted_at" ON "link_server" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "link_server" cascade;`);
  }

}
