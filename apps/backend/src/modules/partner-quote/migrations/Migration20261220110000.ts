import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * A brief step can be hidden: off the buyer's page and out of every figure,
 * without deleting it (#2608).
 */
export class Migration20261220110000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_step" add column if not exists "hidden" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_step" drop column if exists "hidden";`);
  }

}
