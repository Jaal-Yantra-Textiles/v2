import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Does this partner's store accept JYT's network store credit. On unless the
 * partner switches it off: JYT pays for network credit, so accepting it costs
 * the partner nothing (founder, 2026-12-23).
 */
export class Migration20261223170100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "partner" add column if not exists "accepts_network_credit" boolean not null default true;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner" drop column if exists "accepts_network_credit";`)
  }
}
