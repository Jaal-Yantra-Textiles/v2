import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** A sample's price in its parts, frozen on the job. Jobs already there keep null: nothing about them changes. */
export class Migration20261231215000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "maker_amount" numeric null, add column if not exists "raw_maker_amount" jsonb null, add column if not exists "maker_extra_amount" numeric null, add column if not exists "raw_maker_extra_amount" jsonb null, add column if not exists "pattern_amount" numeric null, add column if not exists "raw_pattern_amount" jsonb null, add column if not exists "jyt_fee_amount" numeric null, add column if not exists "raw_jyt_fee_amount" jsonb null, add column if not exists "jyt_fee_gst_amount" numeric null, add column if not exists "raw_jyt_fee_gst_amount" jsonb null, add column if not exists "pattern_kept_at" timestamptz null;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_material" add column if not exists "for_sample_response_id" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "maker_amount", drop column if exists "raw_maker_amount", drop column if exists "maker_extra_amount", drop column if exists "raw_maker_extra_amount", drop column if exists "pattern_amount", drop column if exists "raw_pattern_amount", drop column if exists "jyt_fee_amount", drop column if exists "raw_jyt_fee_amount", drop column if exists "jyt_fee_gst_amount", drop column if exists "raw_jyt_fee_gst_amount", drop column if exists "pattern_kept_at";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_material" drop column if exists "for_sample_response_id";`);
  }
}
