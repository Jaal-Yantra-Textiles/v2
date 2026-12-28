import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Founder 2026-12-28 — a transit loss the producer took as CREDIT comes off
 * their next production bill (`transit_loss_credit`, linked by
 * `transit_loss_id`); one taken as a REPLACEMENT is a job on a waived bill
 * (`replaces_transit_loss_id`, at most one live job per loss). A bill the
 * credit covers in full is `paid`, marked `paid_by_credit_at`.
 */
export class Migration20261228235200 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop constraint if exists "inventory_purchase_bill_adjustment_reason_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add constraint "inventory_purchase_bill_adjustment_reason_check" check ("reason" in ('partial_credit', 'replacement_cheaper', 'replacements_exhausted', 'returned_to_producer', 'refund', 'maker_declined', 'material_short', 'material_withdrawn', 'material_quality', 'run_cancelled', 'transit_loss_credit'));`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add column if not exists "transit_loss_id" text null;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_adjustment_transit_loss_id" ON "inventory_purchase_bill_adjustment" ("transit_loss_id") WHERE deleted_at IS NULL AND transit_loss_id IS NOT NULL;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "replaces_transit_loss_id" text null;`);
    this.addSql(`alter table if exists "inventory_purchase_bill" add column if not exists "paid_by_credit_at" timestamptz null;`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_inventory_purchase_bill_job_replaces_transit_loss_id_unique" ON "inventory_purchase_bill_job" ("replaces_transit_loss_id") WHERE deleted_at IS NULL AND replaces_transit_loss_id IS NOT NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill" drop column if exists "paid_by_credit_at";`);
    this.addSql(`drop index if exists "IDX_inventory_purchase_bill_job_replaces_transit_loss_id_unique";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "replaces_transit_loss_id";`);
    this.addSql(`drop index if exists "IDX_inventory_purchase_bill_adjustment_transit_loss_id";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop column if exists "transit_loss_id";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop constraint if exists "inventory_purchase_bill_adjustment_reason_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add constraint "inventory_purchase_bill_adjustment_reason_check" check ("reason" in ('partial_credit', 'replacement_cheaper', 'replacements_exhausted', 'returned_to_producer', 'refund', 'maker_declined', 'material_short', 'material_withdrawn', 'material_quality', 'run_cancelled'));`);
  }
}
