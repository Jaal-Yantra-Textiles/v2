import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * A sample can be made once in each of its fabrics. `pick_one_fabric` is read
 * into the new column and no longer used; it stays for the server still running
 * while this is released.
 */
export class Migration20261231233100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(
      `alter table if exists "design_inquiry" add column if not exists "fabric_mode" text check ("fabric_mode" in ('all', 'pick_one', 'each')) not null default 'all';`
    )
    this.addSql(`update "design_inquiry" set "fabric_mode" = 'pick_one' where "pick_one_fabric" is true and "fabric_mode" = 'all';`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry" drop column if exists "fabric_mode";`)
  }
}
