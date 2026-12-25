/**
 * #343 — when the Delhivery fulfillment provider is registered, and with what.
 * JYT: unchanged (env token only). A dedicated instance: always, partner-only,
 * any DELHIVERY_* env ignored.
 */
import { readFileSync } from "fs"
import path from "path"

import { delhiveryProviderOptions } from "../delhivery-provider-config"

describe("delhiveryProviderOptions", () => {
  it("JYT with DELHIVERY_API_TOKEN: the same options medusa-config.prod.ts always passed", () => {
    expect(
      delhiveryProviderOptions({ DELHIVERY_API_TOKEN: "jyt_token", DELHIVERY_SANDBOX: "true" })
    ).toEqual({ api_token: "jyt_token", sandbox: true })
    expect(delhiveryProviderOptions({ DELHIVERY_API_TOKEN: "jyt_token" })).toEqual({
      api_token: "jyt_token",
      sandbox: false,
    })
  })

  it("JYT with no token: not registered, as before", () => {
    expect(delhiveryProviderOptions({})).toBeNull()
    expect(delhiveryProviderOptions({ JYT_INSTANCE_PROFILE: "full" })).toBeNull()
  })

  it("an instance with no Delhivery env: registered, partner-only, no token in config", () => {
    expect(delhiveryProviderOptions({ JYT_INSTANCE_PROFILE: "store" })).toEqual({
      partner_credentials_only: true,
    })
  })

  it("an instance that was handed JYT's Delhivery env anyway: the token is ignored", () => {
    const opts = delhiveryProviderOptions({
      JYT_INSTANCE_PROFILE: "store",
      DELHIVERY_API_TOKEN: "JYT_MASTER_TOKEN",
      DELHIVERY_SANDBOX: "true",
    })
    expect(opts).toEqual({ partner_credentials_only: true })
    expect(JSON.stringify(opts)).not.toContain("JYT_MASTER_TOKEN")
  })

  it("medusa-config.prod.ts registers Delhivery through this helper, resolve path written out", () => {
    const src = readFileSync(path.join(__dirname, "../../../medusa-config.prod.ts"), "utf8")
    expect(src).toContain('resolve: "./src/modules/shipping-providers/delhivery"')
    expect(src).toContain("options: delhiveryProviderOptions()")
    expect(src).not.toContain("api_token: process.env.DELHIVERY_API_TOKEN")
  })
})
