import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2791 — JYT's share of a maker's pay on an estimate job, frozen at
 * acceptance (basis points). Null on older jobs: the maker is paid in full.
 */
export class Migration20261208130000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" add column if not exists "commission_bps" integer null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_job" drop column if exists "commission_bps";`);
  }
}
