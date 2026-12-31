import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Two staff marks used by India GST: `handmade_shawl_mark` (5% at any price)
 * and `order_seller_mark` (JYT is the seller on a partner store's order).
 * New, empty tables; nothing existing changes.
 */
export class Migration20261230210000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "handmade_shawl_mark" (
      "id" text not null,
      "product_id" text not null,
      "is_confirmed" boolean not null default false,
      "confirmed_by" text null,
      "confirmed_at" timestamptz null,
      "note" text null,
      "partner_says" boolean null,
      "partner_id" text null,
      "partner_said_at" timestamptz null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "handmade_shawl_mark_pkey" primary key ("id")
    );`);
    this.addSql(`create index if not exists "IDX_handmade_shawl_mark_deleted_at" on "handmade_shawl_mark" ("deleted_at") where "deleted_at" is null;`);
    this.addSql(`create unique index if not exists "IDX_handmade_shawl_mark_product_id_unique" on "handmade_shawl_mark" ("product_id") where "deleted_at" is null;`);

    this.addSql(`create table if not exists "order_seller_mark" (
      "id" text not null,
      "order_id" text not null,
      "seller" text check ("seller" in ('jyt')) not null default 'jyt',
      "reason" text not null,
      "marked_by" text null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null,
      constraint "order_seller_mark_pkey" primary key ("id")
    );`);
    this.addSql(`create index if not exists "IDX_order_seller_mark_deleted_at" on "order_seller_mark" ("deleted_at") where "deleted_at" is null;`);
    this.addSql(`create unique index if not exists "IDX_order_seller_mark_order_id_unique" on "order_seller_mark" ("order_id") where "deleted_at" is null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "order_seller_mark" cascade;`);
    this.addSql(`drop table if exists "handmade_shawl_mark" cascade;`);
  }

}
