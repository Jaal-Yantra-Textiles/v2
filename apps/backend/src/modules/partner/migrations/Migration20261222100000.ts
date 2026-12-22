import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #3014 — a partner's own choice to let JYT's coupons work in their store.
 * Off for everyone: our coupons do not apply on a partner's store unless the
 * partner switches this on in Settings (founder, 2026-12-22).
 *
 * HAND-WRITTEN like the module's other recent migrations.
 */
export class Migration20261222100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner" add column if not exists "accepts_platform_coupons" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner" drop column if exists "accepts_platform_coupons";`);
  }
}
