import { Migration } from "@mikro-orm/migrations";

/** JYT's own store: no fees, never held back for a deposit. Additive, re-runnable. */
export class Migration20261227190000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_account" add column if not exists "house" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_account" drop column if exists "house";`);
  }

}
