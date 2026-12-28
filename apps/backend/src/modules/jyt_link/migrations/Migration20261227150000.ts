import { Migration } from "@mikro-orm/migrations";

/** #3090 — what a dedicated store last told JYT about its network switches. Additive, re-runnable. */
export class Migration20261227150000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_account" add column if not exists "network_share_products" boolean null, add column if not exists "network_report_sales" boolean null, add column if not exists "network_reported_at" timestamptz null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_account" drop column if exists "network_share_products", drop column if exists "network_report_sales", drop column if exists "network_reported_at";`);
  }

}
