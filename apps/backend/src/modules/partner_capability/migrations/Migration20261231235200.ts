import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** #2608: a rate says whether it is what the maker charges us or what we sell at. Old rows say neither. */
export class Migration20261231235200 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_capability_rate" add column if not exists "kind" text check ("kind" in ('maker_cost', 'sell')) null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_capability_rate" drop column if exists "kind";`)
  }
}
