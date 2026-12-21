import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * #2990 — staff's explicit "no on-account limit" choice for JYT materials.
 * Separate from a NULL `materials_on_account_limit`, which means nobody has
 * decided and stays refused. Off for everyone.
 *
 * HAND-WRITTEN like the module's other recent migrations.
 */
export class Migration20261221190000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner" add column if not exists "materials_on_account_unlimited" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner" drop column if exists "materials_on_account_unlimited";`);
  }
}
