import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * The producer pays the courier at its actual cost. Every new column is empty
 * on what was agreed before: empty means "as it was", never "bill it now".
 */
export class Migration20261231230400 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill" add column if not exists "courier_rupees" integer null;`)
    this.addSql(
      `alter table if exists "inventory_purchase_bill_job" add column if not exists "courier_payer" text check ("courier_payer" in ('producer')) null, add column if not exists "courier_estimate_paise" integer null;`
    )
    this.addSql(`alter table if exists "inventory_purchase_bill_material" add column if not exists "freight_producer_share" real null;`)
    this.addSql(
      `create table if not exists "inventory_purchase_bill_courier" ("id" text not null, "bill_id" text not null, "purchase_bill_job_id" text not null, "goods_transfer_id" text not null, "shipment_id" text not null, "actual_paise" integer not null, "billed_rupees" integer not null, "notes" text null, "created_by" text null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "inventory_purchase_bill_courier_pkey" primary key ("id"));`
    )
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_courier_deleted_at" ON "inventory_purchase_bill_courier" ("deleted_at") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "uniq_purchase_bill_courier_shipment" ON "inventory_purchase_bill_courier" ("shipment_id") WHERE deleted_at IS NULL;`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_purchase_bill_courier_bill" ON "inventory_purchase_bill_courier" ("bill_id") WHERE deleted_at IS NULL;`)
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "inventory_purchase_bill_courier" cascade;`)
    this.addSql(`alter table if exists "inventory_purchase_bill_material" drop column if exists "freight_producer_share";`)
    this.addSql(
      `alter table if exists "inventory_purchase_bill_job" drop column if exists "courier_payer", drop column if exists "courier_estimate_paise";`
    )
    this.addSql(`alter table if exists "inventory_purchase_bill" drop column if exists "courier_rupees";`)
  }
}
