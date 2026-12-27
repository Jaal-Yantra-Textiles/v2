import { Migration } from "@mikro-orm/migrations"

/**
 * #3095 follow-up — pieces of a maker's estimate-job run that arrived where
 * they were sent. Nullable: null means no count yet.
 */
export class Migration20261228120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" add column if not exists "arrived_quantity" real null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" drop column if exists "arrived_quantity";`)
  }
}
