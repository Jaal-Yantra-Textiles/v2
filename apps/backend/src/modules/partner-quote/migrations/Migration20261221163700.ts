import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * A buying request can carry the end customer's email, phone and street
 * address. With an email, the supplier's quote is addressed to that customer
 * (she buys straight from the supplier); without one it still goes to the
 * producer, exactly as before.
 */
export class Migration20261221163700 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_enquiry" add column if not exists "for_customer_email" text null, add column if not exists "for_customer_phone" text null, add column if not exists "ship_to_address_1" text null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_enquiry" drop column if exists "for_customer_email", drop column if exists "for_customer_phone", drop column if exists "ship_to_address_1";`);
  }

}
