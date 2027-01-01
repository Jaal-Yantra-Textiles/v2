import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** A maker offers a fabric of their own; JYT verifies it before the producer sees it. */
export class Migration20261231234100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `create table if not exists "design_inquiry_fabric_offer" ("id" text not null, "inquiry_id" text not null, "response_id" text not null, "partner_id" text not null, "name" text not null, "price_per_metre" numeric not null, "metres_per_piece" real not null, "metres_available" real not null, "photo_urls" jsonb not null, "replaces_option" integer null, "status" text check ("status" in ('pending', 'verified', 'rejected', 'withdrawn')) not null default 'pending', "reason" text null, "decided_by" text null, "decided_at" timestamptz null, "from_offer_id" text null, "raw_price_per_metre" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "design_inquiry_fabric_offer_pkey" primary key ("id"));`
    )
    this.addSql(`create index if not exists "IDX_design_inquiry_fabric_offer_deleted_at" on "design_inquiry_fabric_offer" ("deleted_at") where deleted_at is null;`)
    this.addSql(
      `create unique index if not exists "uniq_design_inquiry_fabric_offer_live" on "design_inquiry_fabric_offer" ("response_id") where status <> 'withdrawn' and deleted_at is null;`
    )
    this.addSql(`create index if not exists "idx_design_inquiry_fabric_offer_status" on "design_inquiry_fabric_offer" ("status") where deleted_at is null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "design_inquiry_fabric_offer" cascade;`)
  }
}
