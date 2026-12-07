import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2732 S1b — a producer pays US once for one or more purchases.
 *
 * - `inventory_purchase_bill`: the bill (buyer, frozen total, full | deposit).
 * - `inventory_purchase_bill_payment`: each request for money and its outcome.
 * - `inventory_orders.bill_id`: which bill a purchase is on. Null for every
 *   existing row (we are the buyer), so no backfill.
 *
 * Hand-written idempotent DDL, like the module's other migrations.
 */
export class Migration20261203120000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "inventory_purchase_bill" ("id" text not null, "buyer_partner_id" text not null, "currency_code" text not null default 'inr', "total" numeric not null, "raw_total" jsonb not null, "payment_mode" text check ("payment_mode" in ('full', 'deposit')) not null, "deposit_pct" integer null, "status" text check ("status" in ('awaiting_payment', 'deposit_paid', 'paid', 'cancelled')) not null default 'awaiting_payment', "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_purchase_bill_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_deleted_at" ON "inventory_purchase_bill" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_buyer_partner_id" ON "inventory_purchase_bill" ("buyer_partner_id") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "inventory_purchase_bill_payment" ("id" text not null, "kind" text check ("kind" in ('full', 'deposit', 'balance')) not null, "amount" numeric not null, "raw_amount" jsonb not null, "status" text check ("status" in ('pending', 'paid', 'cancelled')) not null default 'pending', "payu_link" text null, "payu_invoice" text null, "payu_txnid" text null, "paid_at" timestamptz null, "bill_id" text not null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_purchase_bill_payment_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_payment_bill_id" ON "inventory_purchase_bill_payment" ("bill_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_payment_deleted_at" ON "inventory_purchase_bill_payment" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" drop constraint if exists "inventory_purchase_bill_payment_bill_id_foreign";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_payment" add constraint "inventory_purchase_bill_payment_bill_id_foreign" foreign key ("bill_id") references "inventory_purchase_bill" ("id") on update cascade;`);

    this.addSql(`alter table if exists "inventory_orders" add column if not exists "bill_id" text null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_orders_bill_id" ON "inventory_orders" ("bill_id") WHERE deleted_at IS NULL;`);
    this.addSql(`alter table if exists "inventory_orders" drop constraint if exists "inventory_orders_bill_id_foreign";`);
    this.addSql(`alter table if exists "inventory_orders" add constraint "inventory_orders_bill_id_foreign" foreign key ("bill_id") references "inventory_purchase_bill" ("id") on update cascade on delete set null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_orders" drop constraint if exists "inventory_orders_bill_id_foreign";`);
    this.addSql(`drop index if exists "IDX_inventory_orders_bill_id";`);
    this.addSql(`alter table if exists "inventory_orders" drop column if exists "bill_id";`);
    this.addSql(`drop table if exists "inventory_purchase_bill_payment" cascade;`);
    this.addSql(`drop table if exists "inventory_purchase_bill" cascade;`);
  }

}
