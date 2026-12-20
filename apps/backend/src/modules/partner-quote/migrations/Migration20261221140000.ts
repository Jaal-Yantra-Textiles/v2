import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * Optional extras on a partner quote ("her own colour" +500 a colour, "fibre
 * certificate" +500 for the order). Offered at mint, picked at accept; the
 * picked ones become custom cart lines. See `lib/quote-extras.ts`.
 */
export class Migration20261221140000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote" add column if not exists "extras" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote" drop column if exists "extras";`);
  }

}
