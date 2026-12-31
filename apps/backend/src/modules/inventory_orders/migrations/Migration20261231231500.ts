import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** JYT's paid inspection of a maker's job, and its report among the job's checks. Existing jobs have none. */
export class Migration20261231231500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "inspection_location_id" text null, add column if not exists "inspection_order_value" numeric null, add column if not exists "raw_inspection_order_value" jsonb null, add column if not exists "inspection_bps" integer null, add column if not exists "inspection_fee_amount" numeric null, add column if not exists "raw_inspection_fee_amount" jsonb null, add column if not exists "inspection_gst_amount" numeric null, add column if not exists "raw_inspection_gst_amount" jsonb null, add column if not exists "inspection_amount" numeric null, add column if not exists "raw_inspection_amount" jsonb null, add column if not exists "inspection_waiting_since" timestamptz null, add column if not exists "inspected_at" timestamptz null;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" add column if not exists "measurements" jsonb null;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" drop constraint if exists "inventory_purchase_bill_job_check_outcome_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" add constraint "inventory_purchase_bill_job_check_outcome_check" check ("outcome" in ('rework', 'money_back', 'partial_credit', 'asked_maker', 'inspection'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "inspection_location_id", drop column if exists "inspection_order_value", drop column if exists "raw_inspection_order_value", drop column if exists "inspection_bps", drop column if exists "inspection_fee_amount", drop column if exists "raw_inspection_fee_amount", drop column if exists "inspection_gst_amount", drop column if exists "raw_inspection_gst_amount", drop column if exists "inspection_amount", drop column if exists "raw_inspection_amount", drop column if exists "inspection_waiting_since", drop column if exists "inspected_at";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job_check" drop column if exists "measurements";`);
  }
}
