import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** A sample made in each fabric: its pieces on the job, and what a check said of each fabric. */
export class Migration20261231233200 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "fabric_pieces" jsonb null;`)
    this.addSql(
      `alter table if exists "inventory_purchase_bill_job_check" add column if not exists "failed_fabrics" jsonb null, add column if not exists "failed_remedy" text check ("failed_remedy" in ('redo', 'credit')) null, add column if not exists "credit_jyt_amount" numeric null, add column if not exists "raw_credit_jyt_amount" jsonb null;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "fabric_pieces";`)
    this.addSql(
      `alter table if exists "inventory_purchase_bill_job_check" drop column if exists "failed_fabrics", drop column if exists "failed_remedy", drop column if exists "credit_jyt_amount", drop column if exists "raw_credit_jyt_amount";`
    )
  }
}
