/**
 * #3063: what a store instance leaves out, and the proof that JYT's own server
 * leaves out NOTHING.
 *
 * Without `JYT_INSTANCE_PROFILE=store` the config must hold exactly the
 * modules, plugins and providers written in the file, in the same order, and
 * every link file must still define its link. "Exactly as written" is measured
 * by loading the same config with the two wrappers replaced by functions that
 * return their input.
 */
import fs from "fs"
import path from "path"

import {
  OFF_LINK,
  STORE_OFF_MODULES,
  STORE_OFF_PLUGINS,
  STORE_OFF_PROVIDERS,
} from "../instance-modules"

const ROOT = path.resolve(__dirname, "../../..")
const CONFIGS = ["medusa-config.ts", "medusa-config.prod.ts"]
const KEYS = ["JYT_INSTANCE_PROFILE", "JYT_STORE_KEEP_MODULES", "JYT_STORE_KEEP_PROVIDERS"] as const
const SAVED = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]))

const clear = () => KEYS.forEach((k) => delete process.env[k])
beforeEach(clear)
afterAll(() => {
  for (const k of KEYS) {
    if (SAVED[k] === undefined) delete process.env[k]
    else process.env[k] = SAVED[k]
  }
})

/** Load a config file fresh; `asWritten` turns both wrappers into "return the input". */
function loadConfig(file: string, asWritten = false): { modules: any; plugins: any } {
  let out: any
  jest.isolateModules(() => {
    if (asWritten) {
      jest.doMock("../instance-modules", () => ({
        ...jest.requireActual("../instance-modules"),
        withoutOffModules: (x: any) => x,
        withoutOffPlugins: (x: any) => x,
      }))
    } else {
      jest.dontMock("../instance-modules")
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    out = require(path.join(ROOT, file))
  })
  jest.dontMock("../instance-modules")
  return { modules: out.modules, plugins: out.plugins }
}

/** One comparable line per module / plugin / provider, options included, order kept. */
const show = (value: unknown) =>
  JSON.stringify(value, (_k, v) => (typeof v === "function" ? `fn:${v.name}` : v), 1)

const providerIds = (modules: any): string[] =>
  Object.values(modules).flatMap((m: any) => (m?.options?.providers ?? []).map((p: any) => p.id))
const resolves = (modules: any): string[] => Object.values(modules).map((m: any) => m?.resolve)
const pluginNames = (plugins: any[]) => plugins.map((p) => (typeof p === "string" ? p : p.resolve))

describe("JYT's own server loads everything, exactly as written", () => {
  it.each(CONFIGS)("%s: same modules, providers and plugins with the wrappers as without them", (file) => {
    const now = loadConfig(file)
    const written = loadConfig(file, true)
    expect(Object.keys(now.modules).length).toBeGreaterThan(60)
    expect(show(now.modules)).toBe(show(written.modules))
    expect(show(now.plugins)).toBe(show(written.plugins))
  })

  it("the keep lists change nothing there either", () => {
    process.env.JYT_STORE_KEEP_MODULES = "designs"
    process.env.JYT_STORE_KEEP_PROVIDERS = "ups"
    const now = loadConfig("medusa-config.prod.ts")
    expect(show(now.modules)).toBe(show(loadConfig("medusa-config.prod.ts", true).modules))
  })

  it("any value other than `store` is JYT", () => {
    process.env.JYT_INSTANCE_PROFILE = "STORE"
    const now = loadConfig("medusa-config.prod.ts")
    expect(show(now.modules)).toBe(show(loadConfig("medusa-config.prod.ts", true).modules))
  })
})

describe("a store leaves out the listed ones and nothing else", () => {
  it.each(CONFIGS)("%s", (file) => {
    const written = loadConfig(file)
    process.env.JYT_INSTANCE_PROFILE = "store"
    const store = loadConfig(file)

    const gone = resolves(written.modules).filter((r) => !resolves(store.modules).includes(r))
    expect(gone.map((r) => r.replace("./src/modules/", "")).sort()).toEqual([...STORE_OFF_MODULES].sort())

    const goneProviders = providerIds(written.modules).filter((id) => !providerIds(store.modules).includes(id))
    for (const id of goneProviders) expect(STORE_OFF_PROVIDERS).toContain(id)
    for (const id of STORE_OFF_PROVIDERS) expect(providerIds(store.modules)).not.toContain(id)

    const gonePlugins = pluginNames(written.plugins).filter((n) => !pluginNames(store.plugins).includes(n))
    for (const name of gonePlugins) expect(STORE_OFF_PLUGINS).toContain(name)
  })

  it("JYT_STORE_KEEP_MODULES puts one back", () => {
    process.env.JYT_INSTANCE_PROFILE = "store"
    process.env.JYT_STORE_KEEP_MODULES = "designs"
    expect(resolves(loadConfig("medusa-config.prod.ts").modules)).toContain("./src/modules/designs")
  })
})

describe("every module has a decision", () => {
  /**
   * A new module lands on every dedicated store unless someone says otherwise.
   * Adding one makes this fail: put it here (stores load it) or in
   * STORE_OFF_MODULES (they do not, and its links need `linkOff`).
   */
  const KEPT_ON_A_STORE = [
    // Roles and permissions: the staff guard does nothing on a store yet, but
    // the partner's own team roles will live in these tables.
    "access",
    "ai_usage", "analytics", "artisan-product-detail", "carrier_rate_card", "custom-s3-provider", "deployment",
    "email-provider-manager", "email_suppression", "email_templates", "encryption", "feedback", "forms",
    "fx_rates", "jyt_link", "jyt_network", "kit", "mcp_access", "mcp_oauth", "media", "partner",
    "partner-onboarding-profile", "partner-payment-config", "partner-plan", "partner-push",
    "partner-ui-prefs", "partner_billing", "partner_inventory", "payment_schedule", "person",
    "platform-tax-identity", "product-spec", "social-provider", "social_sign_in", "socials",
    "spec_store", "store_credit_grant", "tax_invoice", "unified_order_kind", "unified_order_status", "website",
  ]
  it("is either kept on a store or left out of it, never both", () => {
    const ours = resolves(loadConfig("medusa-config.prod.ts").modules)
      .map((r) => /^\.\/src\/modules\/([^/]+)$/.exec(r || "")?.[1])
      .filter((x): x is string => !!x)
      .sort()
    expect(KEPT_ON_A_STORE.filter((m) => STORE_OFF_MODULES.includes(m))).toEqual([])
    expect(ours).toEqual([...KEPT_ON_A_STORE, ...STORE_OFF_MODULES].sort())
  })
})

describe("links", () => {
  const DIR = path.join(ROOT, "src/links")
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"))
  const source = (f: string) => fs.readFileSync(path.join(DIR, f), "utf8")
  const touches = (f: string) =>
    [...source(f).matchAll(/from\s+["'](?:\.\.\/)+modules\/([^"'/]+)/g)].map((m) => m[1])
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const loadLink = (f: string) => require(path.join(DIR, f)).default

  it("a link touching a left-out module skips itself by naming exactly those modules", () => {
    for (const f of files) {
      const off = [...new Set(touches(f).filter((m) => STORE_OFF_MODULES.includes(m)))].sort()
      const guard = /linkOff\(([^)]*)\)/.exec(source(f))?.[1] ?? ""
      const named = [...guard.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort()
      expect({ file: f, named }).toEqual({ file: f, named: off })
    }
  })

  it("on JYT every link file defines its link", () => {
    expect(files.length).toBeGreaterThan(100)
    for (const f of files) {
      const link = loadLink(f)
      if (!source(f).includes("defineLink(")) continue
      expect({ file: f, off: link?.serviceName === (OFF_LINK as any).serviceName }).toEqual({ file: f, off: false })
    }
  })
})
