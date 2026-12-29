import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Who set where a finished run's goods go: JYT, or the producer. A place JYT
 * set cannot be changed by the producer. Runs set before this get "jyt" where
 * the run's own timeline (or a customer destination) says so; the rest stay
 * null and are read from whose warehouse it is.
 */
export class Migration20261229213500 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" add column if not exists "send_to_set_by" text null;`);
    this.addSql(`alter table if exists "production_runs" drop constraint if exists "production_runs_send_to_set_by_check";`);
    this.addSql(
      `alter table if exists "production_runs" add constraint "production_runs_send_to_set_by_check" check("send_to_set_by" in ('jyt', 'producer'));`
    );
    this.addSql(`
      update "production_runs" r set "send_to_set_by" = 'jyt'
       where r."send_to_set_by" is null
         and (r."send_to_kind" = 'customer'
           or (r."send_to_kind" = 'location' and exists (
             select 1 from "production_run_activity" a
              where a."production_run_id" = r."id" and a."kind" = 'send_to_set' and a."actor_type" = 'admin'
                and a."payload"->'after'->>'locationId' = r."send_to_location_id")));
    `);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "production_runs" drop constraint if exists "production_runs_send_to_set_by_check";`);
    this.addSql(`alter table if exists "production_runs" drop column if exists "send_to_set_by";`);
  }
}
