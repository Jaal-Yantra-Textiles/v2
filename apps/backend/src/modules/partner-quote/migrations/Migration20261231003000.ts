import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * #2608: a brief can hold more than one kind of piece (parts), and staff can
 * give its GST rate. Every new column is empty or off, so existing briefs keep
 * working as they are.
 */
export class Migration20261231003000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "partner_quote_brief_part" ("id" text not null, "option_id" text not null, "title" text not null, "quantity" integer not null, "min_quantity" integer null, "buyer_quantity" integer null, "size" text null, "position" integer not null default 0, "hidden" boolean not null default false, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "partner_quote_brief_part_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_brief_part_option_id" ON "partner_quote_brief_part" ("option_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_brief_part_deleted_at" ON "partner_quote_brief_part" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`alter table if exists "partner_quote_brief_part" add constraint "partner_quote_brief_part_option_id_foreign" foreign key ("option_id") references "partner_quote_brief_option" ("id") on update cascade on delete cascade;`)
    this.addSql(`alter table if exists "partner_quote_brief_step" add column if not exists "part_id" text null;`)
    this.addSql(`alter table if exists "partner_quote_brief_question" add column if not exists "part_id" text null, add column if not exists "only_listed" boolean not null default false, add column if not exists "must_add_up" boolean not null default false;`)
    this.addSql(`alter table if exists "partner_quote_brief" add column if not exists "gst_rate" real null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief" drop column if exists "gst_rate";`)
    this.addSql(`alter table if exists "partner_quote_brief_question" drop column if exists "part_id", drop column if exists "only_listed", drop column if exists "must_add_up";`)
    this.addSql(`alter table if exists "partner_quote_brief_step" drop column if exists "part_id";`)
    this.addSql(`drop table if exists "partner_quote_brief_part" cascade;`)
  }
}
