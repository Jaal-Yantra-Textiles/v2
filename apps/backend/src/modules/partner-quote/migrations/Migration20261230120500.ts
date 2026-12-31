import { Migration } from "@medusajs/framework/mikro-orm/migrations";

/**
 * A brief question can ask for colours (picker + typed name + pieces), and a
 * choice question can take a note per pick and an "Other" (#2608). Existing
 * questions keep their kind and stay without the extra boxes.
 */
export class Migration20261230120500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_question" drop constraint if exists "partner_quote_brief_question_kind_check";`);
    this.addSql(`alter table if exists "partner_quote_brief_question" add constraint "partner_quote_brief_question_kind_check" check ("kind" in ('text', 'long_text', 'number', 'choice', 'multi_choice', 'colours', 'date', 'boolean', 'link', 'file'));`);
    this.addSql(`alter table if exists "partner_quote_brief_question" add column if not exists "allow_custom" boolean not null default false;`);
  }

  override async down(): Promise<void> {
    this.addSql(`alter table if exists "partner_quote_brief_question" drop column if exists "allow_custom";`);
    // The old check knows no "colours": those questions go back to plain text.
    this.addSql(`update "partner_quote_brief_question" set "kind" = 'text', "options" = null where "kind" = 'colours';`);
    this.addSql(`alter table if exists "partner_quote_brief_question" drop constraint if exists "partner_quote_brief_question_kind_check";`);
    this.addSql(`alter table if exists "partner_quote_brief_question" add constraint "partner_quote_brief_question_kind_check" check ("kind" in ('text', 'long_text', 'number', 'choice', 'multi_choice', 'date', 'boolean', 'link', 'file'));`);
  }

}
