import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #3125 hardening — one more bill credit reason, `run_cancelled`: JYT
 * cancelled a maker's run and the unmade share of the job comes off the bill.
 * The reason check is widened, never narrowed.
 */
export class Migration20261228164000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop constraint if exists "inventory_purchase_bill_adjustment_reason_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add constraint "inventory_purchase_bill_adjustment_reason_check" check ("reason" in ('partial_credit', 'replacement_cheaper', 'replacements_exhausted', 'returned_to_producer', 'refund', 'maker_declined', 'material_short', 'material_withdrawn', 'material_quality', 'run_cancelled'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" drop constraint if exists "inventory_purchase_bill_adjustment_reason_check";`);
    this.addSql(`alter table if exists "inventory_purchase_bill_adjustment" add constraint "inventory_purchase_bill_adjustment_reason_check" check ("reason" in ('partial_credit', 'replacement_cheaper', 'replacements_exhausted', 'returned_to_producer', 'refund', 'maker_declined', 'material_short', 'material_withdrawn', 'material_quality'));`);
  }
}
