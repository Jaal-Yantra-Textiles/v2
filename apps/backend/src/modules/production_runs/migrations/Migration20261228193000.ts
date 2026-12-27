import { Migration } from "@mikro-orm/migrations"

/**
 * Founder, 2026-12-28 — pieces a maker handed over (shipped on a courier
 * transfer, counted on a hand-carried one). Nullable: null means none yet.
 */
export class Migration20261228193000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" add column if not exists "handed_over_quantity" real null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" drop column if exists "handed_over_quantity";`)
  }
}
