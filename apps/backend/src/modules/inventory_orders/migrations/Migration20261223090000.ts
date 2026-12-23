import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Founder 2026-12-23 — a producer's bill step can be WAIVED: the row stays as
 * the record, no money came in. Additive: a new status value and three
 * nullable columns.
 */
export class Migration20261223090000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "inventory_purchase_bill_payment" add column if not exists "waived_at" timestamptz null, add column if not exists "waived_by" text null, add column if not exists "waived_reason" text null;`
    )
    this.addSql(
      `alter table if exists "inventory_purchase_bill_payment" drop constraint if exists "inventory_purchase_bill_payment_status_check";`
    )
    this.addSql(
      `alter table if exists "inventory_purchase_bill_payment" add constraint "inventory_purchase_bill_payment_status_check" check ("status" in ('pending', 'paid', 'waived', 'cancelled'));`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `alter table if exists "inventory_purchase_bill_payment" drop constraint if exists "inventory_purchase_bill_payment_status_check";`
    )
    this.addSql(
      `alter table if exists "inventory_purchase_bill_payment" add constraint "inventory_purchase_bill_payment_status_check" check ("status" in ('pending', 'paid', 'cancelled'));`
    )
    this.addSql(
      `alter table if exists "inventory_purchase_bill_payment" drop column if exists "waived_at", drop column if exists "waived_by", drop column if exists "waived_reason";`
    )
  }
}
