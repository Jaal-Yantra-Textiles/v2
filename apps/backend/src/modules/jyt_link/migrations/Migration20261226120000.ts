import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** #3062 — maker orders for dedicated instances: agreements, stand-in orders, the partner's deposit. Additive, re-runnable. */
export class Migration20261226120000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "link_maker_item" ("id" text not null, "partner_id" text not null, "maker_partner_id" text not null, "title" text not null, "unit_price" numeric not null, "raw_unit_price" jsonb not null, "currency_code" text not null default 'inr', "from_location_id" text null, "weight_grams" integer null, "courier_estimate" numeric null, "raw_courier_estimate" jsonb null, "paid_by" text check ("paid_by" in ('partner', 'jyt')) not null default 'partner', "status" text check ("status" in ('active', 'paused')) not null default 'active', "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "link_maker_item_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_maker_item_partner_id" ON "link_maker_item" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_maker_item_maker_partner_id" ON "link_maker_item" ("maker_partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_maker_item_deleted_at" ON "link_maker_item" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "link_maker_order" ("id" text not null, "partner_id" text not null, "instance_audience" text not null, "reference_id" text not null, "display_ref" text null, "maker_partner_id" text not null, "status" text check ("status" in ('awaiting_funds', 'released', 'accepted', 'label_booked', 'shipped', 'delivered', 'canceled')) not null default 'awaiting_funds', "maker_paid_by" text check ("maker_paid_by" in ('partner', 'jyt')) not null default 'partner', "maker_paid_confirmed_at" timestamptz null, "ship_to" jsonb not null, "lines" jsonb not null, "maker_pay" numeric not null, "raw_maker_pay" jsonb not null, "courier_estimate" numeric not null, "raw_courier_estimate" jsonb not null, "weight_grams" integer null, "courier_included" boolean not null default false, "held_amount" numeric not null, "raw_held_amount" jsonb not null, "charged_amount" numeric null, "raw_charged_amount" jsonb null, "from_location_id" text null, "carrier" text null, "awb" text null, "tracking_url" text null, "released_at" timestamptz null, "accepted_at" timestamptz null, "shipped_at" timestamptz null, "delivered_at" timestamptz null, "canceled_at" timestamptz null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "link_maker_order_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_maker_order_partner_id" ON "link_maker_order" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_maker_order_maker_partner_id" ON "link_maker_order" ("maker_partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_maker_order_awb" ON "link_maker_order" ("awb") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_maker_order_deleted_at" ON "link_maker_order" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_link_maker_order_partner_ref_maker_unique" ON "link_maker_order" ("partner_id", "reference_id", "maker_partner_id") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "link_deposit_entry" ("id" text not null, "partner_id" text not null, "kind" text check ("kind" in ('deposit', 'charge', 'refund', 'adjustment')) not null, "amount" numeric not null, "raw_amount" jsonb not null, "currency_code" text not null default 'inr', "maker_order_id" text null, "source_ref" text null, "reason" text not null, "created_by" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "link_deposit_entry_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_deposit_entry_partner_id" ON "link_deposit_entry" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_deposit_entry_maker_order_id" ON "link_deposit_entry" ("maker_order_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_deposit_entry_source_ref" ON "link_deposit_entry" ("source_ref") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_deposit_entry_deleted_at" ON "link_deposit_entry" ("deleted_at") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "link_account" ("id" text not null, "partner_id" text not null, "credit_limit" numeric not null, "raw_credit_limit" jsonb not null, "currency_code" text not null default 'inr', "note" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "link_account_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_link_account_partner_id_unique" ON "link_account" ("partner_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_link_account_deleted_at" ON "link_account" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "link_account" cascade;`);
    this.addSql(`drop table if exists "link_deposit_entry" cascade;`);
    this.addSql(`drop table if exists "link_maker_order" cascade;`);
    this.addSql(`drop table if exists "link_maker_item" cascade;`);
  }

}
