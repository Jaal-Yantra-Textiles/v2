import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2886 S1: every partner admin gets the person behind it.
 *
 * HAND-WRITTEN like Migration20261209150000: the partner module's snapshot is
 * stale, so `db:generate` would not emit this ALTER. `if not exists` keeps it
 * safe to re-run. Nullable, no default: the create flows and the
 * `backfill-partner-admin-person` job fill it.
 */
export class Migration20261217100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_admin" add column if not exists "person_id" text null;`);
    this.addSql(`create index if not exists "IDX_partner_admin_person_id" on "partner_admin" ("person_id") where deleted_at is null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop index if exists "IDX_partner_admin_person_id";`);
    this.addSql(`alter table if exists "partner_admin" drop column if exists "person_id";`);
  }
}
