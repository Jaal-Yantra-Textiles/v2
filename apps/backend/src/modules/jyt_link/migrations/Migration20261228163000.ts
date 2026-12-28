import { Migration } from "@mikro-orm/migrations";

/** #3125 hardening — the fingerprint of what a link write asked, so a reused reference with another request is refused. Additive, re-runnable. */
export class Migration20261228163000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "link_production_job" add column if not exists "request_hash" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "link_production_job" drop column if exists "request_hash";`);
  }

}
