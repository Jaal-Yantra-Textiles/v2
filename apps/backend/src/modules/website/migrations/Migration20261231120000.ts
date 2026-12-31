import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/** #2984: when a store last ran its partner's own scripts. Null = never, as far as we know. */
export class Migration20261231120000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "website" add column if not exists "own_code_last_at" timestamptz null;`)
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "website" drop column if exists "own_code_last_at";`)
  }
}
