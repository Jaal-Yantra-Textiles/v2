import { model } from "@medusajs/framework/utils"

/**
 * One visitor who left their email on a store's site (the home page sign-up
 * box, the footer box).
 *
 * This list belongs to the STORE, not to JYT: a row carries the `website_id`
 * it was left on and is only ever read through that website. It is not a
 * `person` and never joins JYT's own newsletter audience.
 *
 * One row per (website, email): signing up again updates the row (and brings
 * an unsubscribed address back), it never adds a second.
 *
 * `website_id` is plain text on purpose, like `website_shell_version`: the
 * list is read by website and never joined, and a relation would let a
 * website save cascade into it.
 */
export const SIGNUP_STATUSES = ["subscribed", "unsubscribed"] as const

const WebsiteSignup = model
  .define("website_signup", {
    id: model.id({ prefix: "wsu" }).primaryKey(),
    website_id: model.text(),
    /** Trimmed and lower-cased before it is stored. */
    email: model.text(),
    status: model.enum([...SIGNUP_STATUSES]).default("subscribed"),
    /** Where on the site it was left: "home_signup", "footer_signup". */
    source: model.text().default("home_signup"),
    /** What they asked to hear about, e.g. "pre_order". Null = general updates. */
    interest: model.text().nullable(),
    /** The page it was left on (path only is fine). */
    page_url: model.text().nullable(),
    /** How many times this address has been submitted on this store. */
    signup_count: model.number().default(1),
    last_signup_at: model.dateTime(),
    unsubscribed_at: model.dateTime().nullable(),
  })
  .indexes([
    {
      name: "IDX_website_signup_website_email",
      on: ["website_id", "email"],
      unique: true,
      where: "deleted_at IS NULL",
    },
    {
      name: "IDX_website_signup_website_created",
      on: ["website_id", "created_at"],
      where: "deleted_at IS NULL",
    },
  ])

export default WebsiteSignup
