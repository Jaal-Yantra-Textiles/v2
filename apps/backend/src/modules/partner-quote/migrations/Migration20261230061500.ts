import { Migration } from "@medusajs/framework/mikro-orm/migrations"

const ts = `"created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null`

/**
 * #2984 — a buying request sent by a buyer from a partner's own shop: no
 * producer, several pieces, photos, and a refundable deposit.
 */
export class Migration20261230061500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_enquiry" alter column "buyer_partner_id" drop not null;`)
    this.addSql(`alter table if exists "partner_quote_enquiry" add column if not exists "ship_to_address_2" text null, add column if not exists "ship_to_province" text null, add column if not exists "for_customer_company" text null, add column if not exists "for_customer_tax_id" text null, add column if not exists "store_id" text null, add column if not exists "files" jsonb null, add column if not exists "wants_jyt_help" boolean not null default false;`)
    this.addSql(`alter table if exists "partner_quote_enquiry" drop constraint if exists "partner_quote_enquiry_status_check";`)
    this.addSql(`alter table if exists "partner_quote_enquiry" add constraint "partner_quote_enquiry_status_check" check ("status" in ('awaiting_deposit', 'open', 'closed', 'cancelled'));`)
    this.addSql(`alter table if exists "partner_quote_enquiry" drop constraint if exists "partner_quote_enquiry_created_by_type_check";`)
    this.addSql(`alter table if exists "partner_quote_enquiry" add constraint "partner_quote_enquiry_created_by_type_check" check ("created_by_type" in ('admin', 'partner', 'customer'));`)

    this.addSql(`create table if not exists "partner_quote_enquiry_line" ("id" text not null, "enquiry_id" text not null, "product_id" text null, "variant_id" text null, "title" text not null, "variant_title" text null, "options" jsonb null, "thumbnail" text null, "quantity" integer not null, "note" text null, "position" integer not null default 0, ${ts}, constraint "partner_quote_enquiry_line_pkey" primary key ("id"));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_line_enquiry_id" ON "partner_quote_enquiry_line" ("enquiry_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_line_deleted_at" ON "partner_quote_enquiry_line" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`alter table if exists "partner_quote_enquiry_line" add constraint "partner_quote_enquiry_line_enquiry_id_foreign" foreign key ("enquiry_id") references "partner_quote_enquiry" ("id") on update cascade on delete cascade;`)

    this.addSql(`create table if not exists "partner_quote_enquiry_deposit" ("id" text not null, "enquiry_id" text not null, "partner_id" text not null, "store_id" text not null, "sales_channel_id" text not null, "region_id" text not null, "amount" numeric not null, "raw_amount" jsonb not null, "currency_code" text not null, "country_code" text not null, "payment_collection_id" text not null, "token_hash" text not null, "status" text check ("status" in ('awaiting_payment', 'held', 'credited', 'refunding', 'refunded', 'refund_failed')) not null default 'awaiting_payment', "payment_id" text null, "paid_at" timestamptz null, "refund_due_at" timestamptz null, "credited_cart_id" text null, "credited_quote_id" text null, "refund_reason" text null, "refund_error" text null, "refund_attempts" integer not null default 0, "refunded_at" timestamptz null, ${ts}, constraint "partner_quote_enquiry_deposit_pkey" primary key ("id"));`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_deposit_enquiry_id_unique" ON "partner_quote_enquiry_deposit" ("enquiry_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_deposit_payment_collection_id_unique" ON "partner_quote_enquiry_deposit" ("payment_collection_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_deposit_token_hash_unique" ON "partner_quote_enquiry_deposit" ("token_hash") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_deposit_credited_cart_id" ON "partner_quote_enquiry_deposit" ("credited_cart_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_deposit_status" ON "partner_quote_enquiry_deposit" ("status") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_enquiry_deposit_deleted_at" ON "partner_quote_enquiry_deposit" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`alter table if exists "partner_quote_enquiry_deposit" add constraint "partner_quote_enquiry_deposit_enquiry_id_foreign" foreign key ("enquiry_id") references "partner_quote_enquiry" ("id") on update cascade on delete cascade;`)

    this.addSql(`create table if not exists "partner_quote_store_setting" ("id" text not null, "store_id" text not null, "partner_id" text not null, "receives_b2b_requests" boolean not null default false, ${ts}, constraint "partner_quote_store_setting_pkey" primary key ("id"));`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_partner_quote_store_setting_store_id_unique" ON "partner_quote_store_setting" ("store_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_partner_quote_store_setting_deleted_at" ON "partner_quote_store_setting" ("deleted_at") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "partner_quote_store_setting" cascade;`)
    this.addSql(`drop table if exists "partner_quote_enquiry_deposit" cascade;`)
    this.addSql(`drop table if exists "partner_quote_enquiry_line" cascade;`)
    // Requests from a shop have no producer, so they cannot live in the old shape.
    this.addSql(`delete from "partner_quote_enquiry" where "buyer_partner_id" is null;`)
    this.addSql(`alter table if exists "partner_quote_enquiry" drop constraint if exists "partner_quote_enquiry_status_check";`)
    this.addSql(`alter table if exists "partner_quote_enquiry" add constraint "partner_quote_enquiry_status_check" check ("status" in ('open', 'closed', 'cancelled'));`)
    this.addSql(`alter table if exists "partner_quote_enquiry" drop constraint if exists "partner_quote_enquiry_created_by_type_check";`)
    this.addSql(`alter table if exists "partner_quote_enquiry" add constraint "partner_quote_enquiry_created_by_type_check" check ("created_by_type" in ('admin', 'partner'));`)
    this.addSql(`alter table if exists "partner_quote_enquiry" drop column if exists "ship_to_address_2", drop column if exists "ship_to_province", drop column if exists "for_customer_company", drop column if exists "for_customer_tax_id", drop column if exists "store_id", drop column if exists "files", drop column if exists "wants_jyt_help";`)
    this.addSql(`alter table if exists "partner_quote_enquiry" alter column "buyer_partner_id" set not null;`)
  }
}
