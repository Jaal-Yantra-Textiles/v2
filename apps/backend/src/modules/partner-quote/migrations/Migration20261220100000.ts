import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * A brief question can be limited to some styles (options): a ready made
 * style asks only quantity (#2608). Null = every style.
 */
export class Migration20261220100000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_question" add column if not exists "option_ids" jsonb null;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_question" drop column if exists "option_ids";`);
  }

}
