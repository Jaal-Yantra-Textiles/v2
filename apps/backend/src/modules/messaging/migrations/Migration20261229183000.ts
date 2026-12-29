import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Messages between a producer and a maker about one job, request or stock order. */
export class Migration20261229183000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "partner_work_message" ("id" text not null, "about_type" text check ("about_type" in ('production_run', 'design_inquiry', 'maker_order')) not null, "about_id" text not null, "about_label" text not null, "kind" text check ("kind" in ('message', 'reminder', 'reply')) not null, "from_partner_id" text not null, "to_partner_id" text not null, "body" text not null, "reply_to_id" text null, "request_key" text null, "delivery" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "partner_work_message_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_work_message_deleted_at" ON "partner_work_message" (deleted_at) WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "idx_partner_work_message_about" ON "partner_work_message" (about_type, about_id) WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "idx_partner_work_message_to" ON "partner_work_message" (to_partner_id) WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "partner_work_message" cascade;`);
  }

}
