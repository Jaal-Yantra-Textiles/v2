import { Migration } from "@mikro-orm/migrations"

/**
 * A payout line may pay a SELLER their share of a sale on their own store that
 * JYT's gateway collected: `source_type = 'store_sale'`, keyed by `order_id`.
 *
 * Widens the check constraint from Migration20261207140000. Adds no column and
 * back-fills nothing.
 */
export class Migration20261207180000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "payment_submission_item" drop constraint if exists "payment_submission_item_source_type_check";`)
    this.addSql(`alter table if exists "payment_submission_item" add constraint "payment_submission_item_source_type_check" check ("source_type" in ('design', 'task', 'run', 'inventory_order', 'dropship', 'store_sale'));`)
  }

  override async down(): Promise<void> {
    // A store_sale line cannot survive the narrower constraint; refuse rather
    // than silently re-label money.
    this.addSql(`alter table if exists "payment_submission_item" drop constraint if exists "payment_submission_item_source_type_check";`)
    this.addSql(`alter table if exists "payment_submission_item" add constraint "payment_submission_item_source_type_check" check ("source_type" in ('design', 'task', 'run', 'inventory_order', 'dropship'));`)
  }
}
