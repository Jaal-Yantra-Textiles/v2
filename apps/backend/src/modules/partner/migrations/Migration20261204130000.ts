import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2753 — "Take work from other partners" opt-in.
 *
 * RENAMED from Migration20261204120000 (2026-12-04): that name was ALSO used by
 * artisan-product-detail's migration, and migrations are recorded by NAME in
 * one shared table — so whichever ran second was treated as already run.
 * `add column if not exists` makes this safe to run whether or not the column
 * was created under the old name.
 *
 * HAND-WRITTEN for the same reason as Migration20260809052749: the partner
 * module has no snapshot, so `db:generate` emits a no-op instead of this ALTER.
 * Nullable with no default: NULL means "never decided" (on once they have a
 * rate), which a default of false would erase for every existing partner.
 */
export class Migration20261204130000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner" add column if not exists "accepts_partner_work" boolean null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner" drop column if exists "accepts_partner_work";`);
  }

}
