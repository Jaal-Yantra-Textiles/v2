import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Drop-ship maker directory: a maker can hide themselves from sellers looking
 * for someone to drop-ship. Listed by default (founder 2026-12-07), so the
 * default is TRUE for every existing partner.
 *
 * HAND-WRITTEN like Migration20261204130000: the partner module's snapshot is
 * stale, so `db:generate` would not emit this ALTER. `if not exists` keeps it
 * safe to re-run.
 */
export class Migration20261207200000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner" add column if not exists "dropship_listed" boolean not null default true;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner" drop column if exists "dropship_listed";`);
  }
}
