import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

import en from "../../../../i18n/translations/en.json"

const list = vi.fn()
vi.mock("../../../../hooks/api/dedicated", () => ({
  useDeliveryAddresses: () => list(),
  useSaveDeliveryAddress: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock("../../../../components/modals", () => {
  const P = ({ children }: any) => <div>{children}</div>
  const RouteDrawer: any = P
  for (const k of ["Header", "Title", "Body", "Footer", "Form", "Close"]) RouteDrawer[k] = P
  RouteDrawer.Form = ({ form, children }: any) => <FormProvider {...form}>{children}</FormProvider>
  return { RouteDrawer, useRouteModal: () => ({ handleSuccess: vi.fn() }) }
})
const t = (key: string) => {
  const text = key.split(".").reduce((o: any, k) => (o == null ? o : o[k]), en as any)
  return typeof text === "string" ? text : `MISSING:${key}`
}
vi.mock("react-i18next", async (orig) => ({ ...(await orig<any>()), useTranslation: () => ({ t, i18n: { language: "en" } }) }))

import { FormProvider } from "react-hook-form"

import { DeliveryAddressDrawer, deliveryAddressSchema } from "./delivery-address"

const row = (over: Record<string, any> = {}) => ({
  id: "sloc_1", name: "Workshop", complete: true, locked: null,
  address: { address_1: "1 Test Lane", address_2: null, city: "Testpur", province: "Karnataka", postal_code: "560001", phone: "9876543210" },
  ...over,
})
const render = (answer: any) => {
  list.mockReturnValue({ isPending: false, isError: false, ...answer })
  const html = renderToStaticMarkup(<MemoryRouter><DeliveryAddressDrawer /></MemoryRouter>)
  expect(html).not.toContain("MISSING:")
  return html
}

describe("Dedicated server > Delivery address", () => {
  it("shows what is kept, or an empty form to add the first", () => {
    const html = render({ data: { delivery_addresses: [row()] } })
    for (const v of ["1 Test Lane", "Testpur", "Karnataka", "560001", "9876543210"]) expect(html).toContain(`value="${v}"`)
    expect(html).not.toContain("delivery-address-which")
    expect(render({ data: { delivery_addresses: [] } })).toContain('value=""')
  })
  it("one in use says why and cannot be saved", () => {
    const html = render({ data: { delivery_addresses: [row({ locked: "job_with_maker" })] } })
    expect(html).toContain("A maker already has a job that goes to this address")
    expect(html.match(/disabled=""/g)!.length).toBeGreaterThanOrEqual(7)
  })
  it("loads with a skeleton, and says when it could not", () => {
    expect(render({ isPending: true })).not.toContain("<input")
    expect(render({ isError: true })).toContain("Could not load your delivery address")
  })
  it("refuses what a courier could not deliver to", () => {
    const schema = deliveryAddressSchema(t as any)
    const ok = { ...row().address, address_2: "" }
    expect(schema.safeParse(ok).success).toBe(true)
    expect(schema.safeParse({ ...ok, phone: "+91 98765 43210", postal_code: "560 001" }).success).toBe(true)
    for (const bad of [{ address_1: " " }, { city: "" }, { province: "" }, { postal_code: "056001" }, { postal_code: "5600" }, { phone: "12345" }, { phone: "" }]) {
      expect([bad, schema.safeParse({ ...ok, ...bad }).success]).toEqual([bad, false])
    }
  })
})
