import { Migration } from "@mikro-orm/migrations"

/**
 * #2732 Flow B — a payout line may pay a drop-ship SUPPLIER for an order they
 * shipped: `source_type = 'dropship'`, keyed by `order_id`.
 *
 * Widens the inline check constraint from Migration20260828120000. Adds no
 * column and back-fills nothing.
 */
export class Migration20261207140000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "payment_submission_item" drop constraint if exists "payment_submission_item_source_type_check";`)
    this.addSql(`alter table if exists "payment_submission_item" add constraint "payment_submission_item_source_type_check" check ("source_type" in ('design', 'task', 'run', 'inventory_order', 'dropship'));`)
  }

  override async down(): Promise<void> {
    // A dropship line cannot survive the narrower constraint; refuse rather than
    // silently re-label money.
    this.addSql(`alter table if exists "payment_submission_item" drop constraint if exists "payment_submission_item_source_type_check";`)
    this.addSql(`alter table if exists "payment_submission_item" add constraint "payment_submission_item_source_type_check" check ("source_type" in ('design', 'task', 'run', 'inventory_order'));`)
  }
}
