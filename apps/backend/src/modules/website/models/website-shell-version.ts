import { model } from "@medusajs/framework/utils"

/**
 * One stored version of a store's shell (#3033).
 *
 * The shell DOCUMENT is the source of truth for how a store looks; a row is
 * never edited after it is written, except to mark it published. Every save
 * (operations, a restore, an edit made through the old theme editor) is a new
 * row with the next number. `website.theme` is only ever the published
 * version written out in the old theme shape, so today's storefront keeps
 * reading what it always read.
 *
 * Rows hold `website_id` as plain text on purpose: versions are read by number
 * and never joined, and a relation would let a website save cascade into them.
 */
export const SHELL_VERSION_STATUSES = ["draft", "published"] as const
export const SHELL_VERSION_SOURCES = [
  /** A list of checked operations. */
  "ops",
  /** A copy of an older version. */
  "restore",
  /** The first version: the store's theme, converted once. */
  "converted",
  /** An edit made through the old theme editor, taken in afterwards. */
  "legacy_theme",
] as const
export const SHELL_VERSION_AUTHORS = ["partner", "assistant", "admin"] as const

const WebsiteShellVersion = model
  .define("website_shell_version", {
    id: model.id({ prefix: "wsv" }).primaryKey(),
    website_id: model.text(),
    /** 1, 2, 3 … per website. */
    version: model.number(),
    based_on: model.number().nullable(),
    status: model.enum([...SHELL_VERSION_STATUSES]).default("draft"),
    source: model.enum([...SHELL_VERSION_SOURCES]).default("ops"),
    author: model.enum([...SHELL_VERSION_AUTHORS]).default("partner"),
    note: model.text().nullable(),
    restored_from: model.number().nullable(),
    /** `{ list: [...] }`: the operations that made this version from `based_on`. */
    ops: model.json().nullable(),
    doc: model.json(),
    /**
     * Fingerprint of `website.theme` as this version left it when published.
     * A stored theme that no longer matches was changed by the old editor.
     */
    theme_hash: model.text().nullable(),
    published_at: model.dateTime().nullable(),
  })
  .indexes([
    {
      name: "IDX_website_shell_version_website_version",
      on: ["website_id", "version"],
      unique: true,
      where: "deleted_at IS NULL",
    },
  ])

export default WebsiteShellVersion
