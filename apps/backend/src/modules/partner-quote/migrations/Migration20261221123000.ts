import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * A buying request can name the producer's own customer and where the goods
 * ship (sila.you buying stoles for Richa). The quote stays addressed to the
 * producer; suppliers only see who it is for and the ship-to city/postcode.
 */
export class Migration20261221123000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_enquiry" add column if not exists "for_customer_name" text null, add column if not exists "ship_to_city" text null, add column if not exists "ship_to_postal_code" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_enquiry" drop column if exists "for_customer_name", drop column if exists "ship_to_city", drop column if exists "ship_to_postal_code";`);
  }

}
