import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/** Brief extras: a step the buyer may add (her colour, a certificate), counted only when she does. */
export class Migration20261213100000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_step" add column if not exists "optional" boolean not null default false, add column if not exists "buyer_included" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_step" drop column if exists "optional", drop column if exists "buyer_included";`);
  }

}
