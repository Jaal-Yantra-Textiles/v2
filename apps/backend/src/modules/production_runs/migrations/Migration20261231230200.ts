import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** `default`: the producer's only warehouse, filled in when the maker's job started. */
export class Migration20261231230200 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" drop constraint if exists "production_runs_send_to_set_by_check";`)
    this.addSql(
      `alter table if exists "production_runs" add constraint "production_runs_send_to_set_by_check" check("send_to_set_by" in ('jyt', 'producer', 'default'));`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`update "production_runs" set "send_to_set_by" = 'producer' where "send_to_set_by" = 'default';`)
    this.addSql(`alter table if exists "production_runs" drop constraint if exists "production_runs_send_to_set_by_check";`)
    this.addSql(
      `alter table if exists "production_runs" add constraint "production_runs_send_to_set_by_check" check("send_to_set_by" in ('jyt', 'producer'));`
    )
  }
}
