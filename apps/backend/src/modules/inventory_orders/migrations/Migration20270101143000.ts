import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Buy now, choose the drop place later: where a producer's purchase goes is a
 * typed choice on the order. And a purchase-bill payment can be a card page on
 * JYT's Stripe. New nullable columns only; no existing row changes meaning.
 */
export class Migration20270101143000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "drop_choice" text check ("drop_choice" in ('own_warehouse', 'maker', 'later')) null;`)
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "drop_decided_at" timestamptz null;`)
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "drop_design_id" text null;`)
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "drop_ship_started_at" timestamptz null;`)
    this.addSql(`alter table if exists "inventory_orders" add column if not exists "jyt_fee_bps" integer null;`)

    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "provider" text check ("provider" in ('payu', 'stripe')) not null default 'payu';`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "stripe_account" text check ("stripe_account" in ('main', 'au')) null;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "stripe_session_id" text null;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "stripe_payment_intent_id" text null;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "stripe_url" text null;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "charge_currency" text null;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "charged_amount" numeric null;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "raw_charged_amount" jsonb null;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "fx_rate" real null;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "fx_rate_date" text null;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "fx_source" text null;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add column if not exists "quote_expires_at" timestamptz null;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_payment_stripe_intent_unique" ON "inventory_purchase_bill_payment" ("stripe_payment_intent_id") WHERE stripe_payment_intent_id IS NOT NULL AND deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_inventory_purchase_bill_payment_stripe_intent_unique";`)
    for (const c of ["provider", "stripe_account", "stripe_session_id", "stripe_payment_intent_id", "stripe_url", "charge_currency", "charged_amount", "raw_charged_amount", "fx_rate", "fx_rate_date", "fx_source", "quote_expires_at"]) {
      this.addSql(`alter table if exists "inventory_purchase_bill_payment" drop column if exists "${c}";`)
    }
    for (const c of ["drop_choice", "drop_decided_at", "drop_design_id", "drop_ship_started_at", "jyt_fee_bps"]) {
      this.addSql(`alter table if exists "inventory_orders" drop column if exists "${c}";`)
    }
  }
}
