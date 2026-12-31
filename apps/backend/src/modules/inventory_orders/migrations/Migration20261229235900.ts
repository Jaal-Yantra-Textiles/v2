import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Founder 2026-12-29 — cancelling an unpaid producer purchase takes it off its
 * bill as a `purchase_cancelled` credit.
 */
const BEFORE = `'partial_credit', 'replacement_cheaper', 'replacements_exhausted', 'returned_to_producer', 'refund', 'maker_declined', 'material_short', 'material_withdrawn', 'material_quality', 'run_cancelled', 'transit_loss_credit'`;

const allow = (reasons: string) => [
  `alter table if exists "inventory_purchase_bill_adjustment" drop constraint if exists "inventory_purchase_bill_adjustment_reason_check";`,
  `alter table if exists "inventory_purchase_bill_adjustment" add constraint "inventory_purchase_bill_adjustment_reason_check" check ("reason" in (${reasons}));`,
];

export class Migration20261229235900 extends Migration {
  override async up(): Promise<void> {
    for (const sql of allow(`${BEFORE}, 'purchase_cancelled'`)) this.addSql(sql);
  }

  override async down(): Promise<void> {
    for (const sql of allow(BEFORE)) this.addSql(sql);
  }
}
