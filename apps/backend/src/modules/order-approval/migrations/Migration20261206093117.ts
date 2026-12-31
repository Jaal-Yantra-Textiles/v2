import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #5016 — a buyer can answer "keep what's made, cancel the rest". Widens the
 * status check; no row changes.
 */
export class Migration20261206093117 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "order_approval" drop constraint if exists "order_approval_status_check";`);
    this.addSql(`alter table if exists "order_approval" add constraint "order_approval_status_check" check("status" in ('pending', 'approved', 'rejected', 'superseded', 'cancel_requested'));`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "order_approval" drop constraint if exists "order_approval_status_check";`);
    this.addSql(`alter table if exists "order_approval" add constraint "order_approval_status_check" check("status" in ('pending', 'approved', 'rejected', 'superseded'));`);
  }

}
