import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2732 — "onboarded by JYT". Founder 2026-12-08: every current partner was
 * onboarded by JYT, so the default is TRUE for every existing row.
 *
 * HAND-WRITTEN like Migration20261207200000: the partner module's snapshot is
 * stale, so `db:generate` would not emit this ALTER. `if not exists` keeps it
 * safe to re-run.
 */
export class Migration20261209150000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner" add column if not exists "onboarded_by_jyt" boolean not null default true;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner" drop column if exists "onboarded_by_jyt";`);
  }
}
