import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** The producer asked for JYT's paid inspection. Off on every request already there. */
export class Migration20261231231600 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry" add column if not exists "jyt_inspection" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "design_inquiry" drop column if exists "jyt_inspection";`);
  }
}
