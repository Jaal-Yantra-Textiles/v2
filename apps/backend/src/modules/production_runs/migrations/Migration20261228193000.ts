import { Migration } from "@mikro-orm/migrations"

/**
 * Founder, 2026-12-28 — pieces a maker handed over (nullable: none yet), and
 * whether the producer asked for the pieces to be insured in transit (off).
 */
export class Migration20261228193000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" add column if not exists "handed_over_quantity" real null;`)
    this.addSql(`alter table if exists "production_runs" add column if not exists "insure_in_transit" boolean not null default false;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" drop column if exists "handed_over_quantity";`)
    this.addSql(`alter table if exists "production_runs" drop column if exists "insure_in_transit";`)
  }
}
