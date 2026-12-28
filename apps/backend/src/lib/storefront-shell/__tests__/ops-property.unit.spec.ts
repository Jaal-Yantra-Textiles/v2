/**
 * Property-style tests: thousands of random operation lists, from a seeded
 * generator (the same seed always replays the same run; a failure prints it).
 *
 * After EVERY call, whatever was sent:
 *   - the document that comes back is valid;
 *   - a refused call returns the very same document, untouched;
 *   - no element changed unless an operation named it;
 *   - ids stay unique;
 *   - the brand changed only if a brand operation was sent;
 *   - the input document was not modified.
 */
import { websiteThemeSchema } from "../../../api/partners/storefront/website/theme/validators"
import {
  BRAND_TOKEN_PATHS,
  ELEMENT_CATALOGUE,
  ELEMENT_TYPES,
  OP_NAMES,
  SHELL_REGIONS,
  ShellDoc,
  ShellElement,
  applyOps,
  fromLegacyTheme,
  listSettingKeys,
  settingKeys,
  toLegacyTheme,
  validateShell,
} from "../index"
import { FULL_THEME, Rng, SAMPLE_SETTINGS, prng, randomLegacyTheme } from "./shell-fixtures"

const SEQUENCES = 2500
const CALLS_PER_SEQUENCE = 6

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))
/** Page operations have their own seeded run in pages.unit.spec.ts. */
// Style operations have their own spec (styles.unit.spec.ts).
const REGION_OP_NAMES = OP_NAMES.filter((n) => !n.endsWith("_page") && n !== "set_style" && n !== "set_drawing")
const elements = (doc: ShellDoc): ShellElement[] => SHELL_REGIONS.flatMap((r) => doc.regions[r])

const BRAND_SAMPLE: Record<string, any> = {
  "identity.store_name": "Example Weaves",
  "identity.tagline": "Handwoven",
  "identity.logo_url": "/logo.png",
  "identity.favicon_url": "/favicon.ico",
  "identity.kit": "atelier",
  "typography.font_family": "Inter",
  "typography.heading_font_family": "Playfair Display",
  "typography.base_font_size": "15px",
  "typography.heading_weight": "700",
  "buttons.primary_style": "outline",
  "radius.button": "8px",
  "motion.enabled": false,
  "motion.duration": "fast",
  "motion.hero_entrance": "zoom-out",
  "motion.section_entrance": "fade-up",
  "motion.stagger_delay": 90,
}
const brandValue = (r: Rng, token: string) =>
  token.startsWith("colors.") ? `#${r.int(0xffffff).toString(16).padStart(6, "0")}` : BRAND_SAMPLE[token]

/** Things a careless or hostile sender might put in a value. */
const POISON = [
  "javascript:alert(1)",
  "<script>alert(1)</script>",
  { nested: "object" },
  null,
  -1,
  "x".repeat(5000),
  ["a"],
]

function position(r: Rng, list: ShellElement[], everyId: string[]): any {
  const roll = r.next()
  if (roll < 0.3 || list.length === 0) return undefined
  if (roll < 0.55) return { index: r.int(list.length + (r.chance(0.1) ? 3 : 1)) }
  const anchor = r.chance(0.9) ? r.pick(list).id : r.pick(everyId)
  return r.chance(0.5) ? { after: anchor } : { before: anchor }
}

function randomOp(r: Rng, doc: ShellDoc): any {
  const all = elements(doc)
  const everyId = all.map((e) => e.id)
  const el = r.pick(all)
  const def = ELEMENT_CATALOGUE[el.type]
  const sample = SAMPLE_SETTINGS[el.type]
  const id = r.chance(0.95) ? el.id : r.pick(["ghost", "hero-9", "x"])
  const name = r.pick(REGION_OP_NAMES)

  switch (name) {
    case "add_element": {
      const type = r.chance(0.5) ? "free_layout" : r.pick(ELEMENT_TYPES)
      const target = ELEMENT_CATALOGUE[type]
      const region = r.chance(0.92) ? target.regions[0] : r.pick(SHELL_REGIONS)
      const op: any = { op: name, region, type, settings: clone(SAMPLE_SETTINGS[type]) }
      if (r.chance(0.3)) op.id = r.chance(0.9) ? `n${r.int(1_000_000)}` : r.pick(everyId)
      if (target.variants.length && r.chance(0.5)) op.variant = r.pick(target.variants)
      if (r.chance(0.05)) op.variant = "no-such-look"
      if (r.chance(0.2)) op.hidden = r.chance(0.5)
      const at = position(r, doc.regions[region], everyId)
      if (at) op.at = at
      return op
    }
    case "update_settings": {
      const keys = settingKeys(def)
      const set: Record<string, any> = {}
      for (const key of r.subset(keys, 0.4)) set[key] = clone(sample[key])
      const unset = r.subset(keys.filter((k) => !(k in set)), 0.2)
      if (r.chance(0.08)) set[r.chance(0.5) ? "made_up" : r.pick(keys.length ? keys : ["x"])] = r.pick(POISON)
      const op: any = { op: name, id }
      if (Object.keys(set).length || r.chance(0.5)) op.set = set
      if (unset.length || r.chance(0.3)) op.unset = unset
      return op
    }
    case "set_variant":
      return {
        op: name,
        id,
        variant: r.chance(0.2) ? null : r.chance(0.85) && def.variants.length ? r.pick(def.variants) : "no-such-look",
      }
    case "set_hidden":
      return { op: name, id, hidden: r.chance(0.5) }
    case "move_element": {
      const region = SHELL_REGIONS.find((x) => doc.regions[x].includes(el))!
      return { op: name, id, at: position(r, doc.regions[region], everyId) ?? { index: 0 } }
    }
    case "remove_element":
      return { op: name, id }
    case "insert_item":
    case "update_item":
    case "remove_item":
    case "move_item": {
      // Aim at an element that has a list most of the time.
      const withLists = all.filter((e) => listSettingKeys(ELEMENT_CATALOGUE[e.type]).length)
      const target = r.chance(0.9) && withLists.length ? r.pick(withLists) : el
      const lists = listSettingKeys(ELEMENT_CATALOGUE[target.type])
      const key = lists.length && r.chance(0.95) ? r.pick(lists) : "heading"
      const current = (target.settings[key] as any[]) ?? []
      const length = Array.isArray(current) ? current.length : 0
      const index = r.int(length + (r.chance(0.15) ? 2 : 1))
      const item = clone(SAMPLE_SETTINGS[target.type]?.[key]?.[0] ?? { label: "x" })
      if (name === "insert_item") {
        const op: any = { op: name, id: target.id, key, item: r.chance(0.07) ? r.pick(POISON) : item }
        if (r.chance(0.5)) op.index = index
        return op
      }
      if (name === "update_item") {
        const keys = Object.keys(item)
        const set: Record<string, any> = {}
        for (const k of r.subset(keys, 0.5)) set[k] = r.chance(0.07) ? r.pick(POISON) : item[k]
        const op: any = { op: name, id: target.id, key, index }
        if (Object.keys(set).length || r.chance(0.3)) op.set = set
        if (r.chance(0.2)) op.unset = r.subset(keys.filter((k) => !(k in set)), 0.4)
        return op
      }
      if (name === "remove_item") return { op: name, id: target.id, key, index }
      return { op: name, id: target.id, key, from: index, to: r.int(length + 1) }
    }
    case "set_nav_links": {
      const links = r.subset(
        [
          { label: "Shop", href: "/store" },
          { label: "About", href: "/pages/about", children: [{ label: "Makers", href: "/pages/makers" }] },
          { label: "Contact", href: "mailto:hello@example.com" },
          { label: "Journal", href: "https://journal.example.com" },
        ],
        0.6
      )
      if (r.chance(0.08)) links.push({ label: "Bad", href: "javascript:alert(1)" })
      const op: any = { op: name, links }
      if (r.chance(0.3)) op.id = r.chance(0.85) ? "site_header" : id
      return op
    }
    case "set_brand": {
      const set: Record<string, any> = {}
      for (const token of r.subset(BRAND_TOKEN_PATHS, 0.2)) set[token] = brandValue(r, token)
      const unset = r.subset(BRAND_TOKEN_PATHS.filter((t) => !(t in set)), 0.1)
      if (r.chance(0.08)) set[r.pick(["colors.primary", "colors.glow", "radius.button"])] = r.pick(POISON)
      const op: any = { op: name }
      if (Object.keys(set).length || r.chance(0.4)) op.set = set
      if (unset.length) op.unset = unset
      return op
    }
  }
}

describe("random operation lists (seeded)", () => {
  it(`${SEQUENCES} sequences of ${CALLS_PER_SEQUENCE} calls keep every promise`, () => {
    const accepted: Record<string, number> = {}
    const refusedCodes: Record<string, number> = {}
    let calls = 0
    let refusals = 0
    let opsSent = 0
    let shallowChecks = 0

    for (let seed = 1; seed <= SEQUENCES; seed++) {
      const r = prng(seed * 7919)
      let doc = fromLegacyTheme(seed % 5 === 0 ? FULL_THEME : randomLegacyTheme(r))

      for (let call = 0; call < CALLS_PER_SEQUENCE; call++) {
        const label = `seed ${seed} call ${call}`
        // Later operations in a list are generated against the same starting
        // document, so some will be stale: that is a real case too.
        const ops = Array.from({ length: 1 + r.int(4) }, () => randomOp(r, doc))
        const sent = JSON.stringify(ops)
        const before = clone(doc)
        const result = applyOps(doc, ops)
        calls++
        opsSent += ops.length

        // The input (document and operations) is never modified.
        expect([label, doc]).toEqual([label, before])
        expect([label, JSON.stringify(ops)]).toEqual([label, sent])

        // What comes back is always a valid document.
        expect([label, validateShell(result.doc).errors]).toEqual([label, []])

        if (result.errors.length) {
          refusals++
          expect(result.doc).toBe(doc)
          expect(result.changed_ids).toEqual([])
          expect(result.brand_changed).toBe(false)
          for (const e of result.errors) {
            refusedCodes[e.code] = (refusedCodes[e.code] ?? 0) + 1
            expect([label, typeof e.op_index]).toEqual([label, "number"])
            expect([label, e.path.startsWith("ops[") || e.path.startsWith("regions.")]).toEqual([label, true])
          }
          continue
        }

        const after = result.doc
        const beforeById = new Map(elements(before).map((e) => [e.id, e]))
        const afterById = new Map(elements(after).map((e) => [e.id, e]))

        // Ids are unique.
        expect([label, afterById.size]).toEqual([label, elements(after).length])

        // What each operation named. An add names the id it made.
        const header = before.regions.header.find((e) => e.type === "site_header")!.id
        const named = new Set<string>()
        const contentNamed = new Set<string>()
        for (const op of ops) {
          const target = op.op === "set_nav_links" ? op.id ?? header : op.id
          if (op.op === "set_brand" || op.op === "add_element") continue
          named.add(target)
          if (op.op !== "move_element") contentNamed.add(target)
        }
        const created = [...afterById.keys()].filter((x) => !beforeById.has(x))
        expect([label, created.length <= ops.filter((o) => o.op === "add_element").length]).toEqual([label, true])

        // changed_ids only ever lists what was named or created.
        for (const changed of result.changed_ids) {
          expect([label, changed, named.has(changed) || !beforeById.has(changed)]).toEqual([label, changed, true])
        }

        // NO element that was not named has changed, moved region or vanished.
        for (const [elementId, was] of beforeById) {
          if (contentNamed.has(elementId)) continue
          expect([label, elementId, afterById.get(elementId)]).toEqual([label, elementId, was])
        }
        for (const region of SHELL_REGIONS) {
          const untouched = (list: ShellElement[]) =>
            list.map((e) => e.id).filter((x) => beforeById.has(x) && !named.has(x))
          const kept = untouched(after.regions[region])
          expect([label, region, kept]).toEqual([
            label,
            region,
            untouched(before.regions[region]).filter((x) => afterById.has(x)),
          ])
          // …and nothing crossed from one region to another.
          for (const e of after.regions[region]) {
            if (beforeById.has(e.id)) {
              expect([label, e.id, before.regions[region].some((b) => b.id === e.id)]).toEqual([label, e.id, true])
            }
          }
        }

        // An element named by ONE update_settings and nothing else changed in
        // exactly the keys that operation listed: every other key is as it was.
        for (const op of ops) {
          if (op.op !== "update_settings") continue
          const others = ops.filter((o) => o !== op && (o.id === op.id || (o.op === "set_nav_links" && !o.id && op.id === header)))
          if (others.length) continue
          const was = beforeById.get(op.id)!
          const expected: Record<string, any> = { ...was.settings, ...(op.set ?? {}) }
          for (const key of op.unset ?? []) delete expected[key]
          expect([label, op.id, afterById.get(op.id)]).toEqual([label, op.id, { ...was, settings: expected }])
          shallowChecks++
        }

        // The brand moves only when asked.
        const brandOps = ops.some((o) => o.op === "set_brand")
        expect([label, result.brand_changed]).toEqual([label, brandOps])
        if (!brandOps) expect([label, after.brand]).toEqual([label, before.brand])
        expect([label, after.legacy_extras]).toEqual([label, before.legacy_extras])

        // And the storefront can still be handed a theme it accepts.
        if (call === CALLS_PER_SEQUENCE - 1 || seed % 10 === 0) {
          expect([label, websiteThemeSchema.safeParse(toLegacyTheme(after)).success]).toEqual([label, true])
        }

        for (const op of ops) accepted[op.op] = (accepted[op.op] ?? 0) + 1
        doc = after
      }
    }

    // The run was not vacuous: plenty accepted, plenty refused, every
    // operation accepted many times, and the refusals were of many kinds.
    expect(calls).toBe(SEQUENCES * CALLS_PER_SEQUENCE)
    expect(opsSent).toBeGreaterThan(calls * 2)
    expect(refusals).toBeGreaterThan(calls * 0.2)
    expect(calls - refusals).toBeGreaterThan(calls * 0.2)
    expect(shallowChecks).toBeGreaterThan(300)
    for (const name of REGION_OP_NAMES) {
      expect([name, (accepted[name] ?? 0) > 150]).toEqual([name, true])
    }
    for (const code of [
      "unknown_id",
      "unknown_key",
      "invalid_value",
      "invalid_type",
      "invalid_variant",
      "too_many",
      "out_of_range",
      "required_element",
      "duplicate_id",
      "not_a_list",
      "null_value",
      "empty_change",
      "unknown_token",
      "wrong_region",
    ]) {
      expect([code, (refusedCodes[code] ?? 0) > 0]).toEqual([code, true])
    }
  })

  it("replays identically from the same seed", () => {
    const run = (seed: number) => {
      const r = prng(seed)
      let doc = fromLegacyTheme(randomLegacyTheme(r))
      for (let i = 0; i < 20; i++) doc = applyOps(doc, [randomOp(r, doc), randomOp(r, doc)]).doc
      return JSON.stringify(doc)
    }
    expect(run(42)).toBe(run(42))
    expect(run(42)).not.toBe(run(43))
  })
})
