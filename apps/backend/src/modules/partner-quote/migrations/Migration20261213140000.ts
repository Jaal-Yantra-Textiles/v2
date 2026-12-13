import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * A brief step charged once for the order, not per piece: "₹500 per colour"
 * is one dye lot for all her stoles.
 */
export class Migration20261213140000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_step" add column if not exists "per_order" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_step" drop column if exists "per_order";`);
  }

}
