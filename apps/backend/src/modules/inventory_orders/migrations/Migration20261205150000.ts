import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2753 QC — the producer checks a maker's finished work before the balance is
 * asked for. Two nullable columns on the job; no existing row changes meaning.
 *
 * Hand-written idempotent DDL, like the module's other migrations.
 */
export class Migration20261205150000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "quality_check_task_id" text null;`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "quality_checked_at" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "quality_checked_at";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "quality_check_task_id";`);
  }
}
