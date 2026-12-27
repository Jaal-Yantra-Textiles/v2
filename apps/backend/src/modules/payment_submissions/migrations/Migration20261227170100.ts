import { Migration } from "@mikro-orm/migrations"

/**
 * #3095 — retention. A payout may be the HELD part of a run's pay
 * (`hold_reason = 'retention'`, released after `held_until`), carrying one
 * `retention` line. Three nullable columns; every existing payout stays null
 * (nothing held). Widens the line source check by one value.
 */
export class Migration20261227170100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "payment_submission" add column if not exists "hold_reason" text null, add column if not exists "held_until" timestamptz null, add column if not exists "held_for_run_id" text null;`)
    this.addSql(`alter table if exists "payment_submission" drop constraint if exists "payment_submission_hold_reason_check";`)
    this.addSql(`alter table if exists "payment_submission" add constraint "payment_submission_hold_reason_check" check ("hold_reason" in ('retention'));`)
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_payment_submission_held_for_run_id" ON "payment_submission" ("held_for_run_id") WHERE deleted_at IS NULL AND held_for_run_id IS NOT NULL;`)
    this.addSql(`alter table if exists "payment_submission_item" drop constraint if exists "payment_submission_item_source_type_check";`)
    this.addSql(`alter table if exists "payment_submission_item" add constraint "payment_submission_item_source_type_check" check ("source_type" in ('design', 'task', 'run', 'inventory_order', 'dropship', 'store_sale', 'retention'));`)
  }

  override async down(): Promise<void> {
    // A retention line cannot survive the narrower constraint; refuse rather
    // than silently re-label money.
    this.addSql(`alter table if exists "payment_submission_item" drop constraint if exists "payment_submission_item_source_type_check";`)
    this.addSql(`alter table if exists "payment_submission_item" add constraint "payment_submission_item_source_type_check" check ("source_type" in ('design', 'task', 'run', 'inventory_order', 'dropship', 'store_sale'));`)
    this.addSql(`drop index if exists "IDX_payment_submission_held_for_run_id";`)
    this.addSql(`alter table if exists "payment_submission" drop constraint if exists "payment_submission_hold_reason_check";`)
    this.addSql(`alter table if exists "payment_submission" drop column if exists "hold_reason", drop column if exists "held_until", drop column if exists "held_for_run_id";`)
  }
}
