import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2935: `partner_trade_listing` — per product, may OTHER partners buy it.
 *
 * HAND-WRITTEN like Migration20261217100000 (the partner module's snapshot is
 * stale, so `db:generate` would emit unrelated changes). `if not exists`
 * keeps it safe to re-run.
 */
export class Migration20261219160000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists "partner_trade_listing" (
      "id" text not null,
      "partner_id" text not null,
      "product_id" text not null,
      "enabled" boolean not null default false,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "partner_trade_listing_pkey" primary key ("id")
    );`);
    this.addSql(`create unique index if not exists "IDX_partner_trade_listing_partner_id_product_id_unique" on "partner_trade_listing" ("partner_id", "product_id") where deleted_at is null;`);
    this.addSql(`create index if not exists "IDX_partner_trade_listing_product_id" on "partner_trade_listing" ("product_id") where deleted_at is null;`);
    this.addSql(`create index if not exists "IDX_partner_trade_listing_deleted_at" on "partner_trade_listing" ("deleted_at") where deleted_at is null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "partner_trade_listing" cascade;`);
  }
}
