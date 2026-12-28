import { Migration } from "@mikro-orm/migrations";

/**
 * #3156 fixes — the store's production mirror:
 *  - `pending_events`: an outbox, so an emit that fails is retried (once);
 *  - `missing_count` + `state_before_gone`: one missing answer is not "gone",
 *    and a job that comes back never re-announces a step;
 *  - `buyer_told_order_ids`: each buyer order is told "in production" once,
 *    including one tied after the maker started, or a re-tie to another order.
 * Additive, re-runnable. Rows already told keep their order as told; nothing
 * owes events at the cut-over.
 */
export class Migration20261228170000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "network_production_job" add column if not exists "buyer_told_order_ids" text[] null;`);
    this.addSql(`alter table if exists "network_production_job" add column if not exists "pending_events" jsonb null;`);
    this.addSql(`alter table if exists "network_production_job" add column if not exists "missing_count" integer not null default 0;`);
    this.addSql(`alter table if exists "network_production_job" add column if not exists "state_before_gone" text null;`);
    this.addSql(`update "network_production_job" set "buyer_told_order_ids" = array["order_id"] where "buyer_told_in_production_at" is not null and "order_id" is not null and "buyer_told_order_ids" is null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "network_production_job" drop column if exists "buyer_told_order_ids";`);
    this.addSql(`alter table if exists "network_production_job" drop column if exists "pending_events";`);
    this.addSql(`alter table if exists "network_production_job" drop column if exists "missing_count";`);
    this.addSql(`alter table if exists "network_production_job" drop column if exists "state_before_gone";`);
  }

}
