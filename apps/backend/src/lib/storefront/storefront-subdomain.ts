/**
 * The one rule for turning a partner's handle (or name) into the label of its
 * shop address, `<label>.cicilabel.com`.
 *
 * A DNS label may hold only a-z, 0-9 and "-", must not start or end with "-",
 * and is at most 63 characters. The old rule let "_" and "." through:
 * "partner_chittaranjan-sai" became the shop address, Vercel refused it (and
 * the error was swallowed), no certificate was issued, and the shop never
 * loaded (2026-12-10). A "." would instead make a nested name the wildcard
 * certificate does not cover.
 *
 * A leading "partner_" / "partner-" is dropped: it is an internal prefix some
 * handles carry, not part of the shop's name.
 */
export function storefrontSubdomain(raw: string | null | undefined): string {
  const label = String(raw ?? "")
    .toLowerCase()
    .replace(/^partner[_-]/, "")
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "")
  return label
}
