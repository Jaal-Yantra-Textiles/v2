import { Trash } from "@medusajs/icons"
import {
  Button,
  Heading,
  IconButton,
  Input,
  Label,
  RadioGroup,
  Select,
  Text,
  Textarea,
  toast,
} from "@medusajs/ui"
import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"

import { RouteFocusModal } from "../../../components/modals"
import { useCustomers } from "../../../hooks/api/customers"
import {
  DraftCustomerInput,
  DraftItemInput,
  useCreatePartnerDraftOrder,
} from "../../../hooks/api/partner-draft-orders"
import { usePartnerStores } from "../../../hooks/api/partner-stores"
import { useProducts } from "../../../hooks/api/products"
import { getStylizedAmount } from "../../../lib/money-amount-helpers"

/**
 * Orders → Drafts → New (#2943, founder note #15): an order for the partner's
 * own customer, the way the mobile app makes one. Pick a buyer (or add one),
 * add lines from your products (or a new item with a price), then save the
 * draft. It becomes a real order on the draft's page.
 */

type Line =
  | { key: string; kind: "variant"; variant_id: string; label: string; quantity: number; price: string }
  | { key: string; kind: "new"; title: string; quantity: number; price: string }

const newKey = () => Math.random().toString(36).slice(2)

/** A typed price, or undefined when blank. NaN never reaches the server. */
export const parsePrice = (v: string): number | undefined => {
  const t = v.trim()
  if (!t) return undefined
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

/** The lines the API takes; null with a reason when one is not ready. */
export const toDraftItems = (
  lines: Line[]
): { items: DraftItemInput[] } | { error: string } => {
  if (!lines.length) return { error: "Add at least one item." }
  const items: DraftItemInput[] = []
  for (const l of lines) {
    if (!(l.quantity >= 1)) return { error: "Each item needs a quantity of 1 or more." }
    const price = parsePrice(l.price)
    if (l.kind === "variant") {
      items.push({
        variant_id: l.variant_id,
        quantity: l.quantity,
        ...(price !== undefined ? { unit_price: price } : {}),
      })
    } else {
      if (!l.title.trim()) return { error: "Give the new item a name." }
      if (price === undefined) return { error: `Give “${l.title}” a price.` }
      items.push({ new_product: { title: l.title.trim(), price }, quantity: l.quantity })
    }
  }
  return { items }
}

export const DraftCreate = () => {
  const navigate = useNavigate()
  const { stores } = usePartnerStores()
  const store = stores?.[0]
  const currency =
    (store?.supported_currencies ?? []).find((c: { is_default?: boolean }) => c.is_default)
      ?.currency_code ??
    store?.supported_currencies?.[0]?.currency_code ??
    "inr"

  // Buyer
  const [buyerMode, setBuyerMode] = useState<"existing" | "new">("existing")
  const [search, setSearch] = useState("")
  const [customerId, setCustomerId] = useState("")
  const { customers = [] } = useCustomers({ q: search || undefined, limit: 20 }) as any
  const [buyer, setBuyer] = useState<DraftCustomerInput>({ type: "individual" })

  // Lines
  const { products = [] } = useProducts() as { products?: any[] }
  const variantOptions = useMemo(
    () =>
      products
        .filter((p) => p.status !== "rejected")
        .flatMap((p) =>
          (p.variants ?? []).map((v: any) => {
            const price = (v.prices ?? []).find(
              (x: any) => x.currency_code?.toLowerCase() === currency.toLowerCase()
            )?.amount
            const many = (p.variants ?? []).length > 1
            return {
              id: v.id as string,
              label: many ? `${p.title} · ${v.title}` : (p.title as string),
              price: price != null ? Number(price) : undefined,
            }
          })
        ),
    [products, currency]
  )
  const [lines, setLines] = useState<Line[]>([])
  const [pick, setPick] = useState("")

  // Ship-to + note
  const [address, setAddress] = useState<Record<string, string>>({})
  const [note, setNote] = useState("")

  const { mutateAsync, isPending } = useCreatePartnerDraftOrder()

  const addPicked = (id: string) => {
    const v = variantOptions.find((o) => o.id === id)
    if (!v) return
    setLines((ls) => [
      ...ls,
      {
        key: newKey(),
        kind: "variant",
        variant_id: v.id,
        label: v.label,
        quantity: 1,
        price: v.price != null ? String(v.price) : "",
      },
    ])
    setPick("")
  }

  const update = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? ({ ...l, ...patch } as Line) : l)))

  const submit = async () => {
    const built = toDraftItems(lines)
    if ("error" in built) return toast.error(built.error)

    let customer: DraftCustomerInput
    if (buyerMode === "existing") {
      if (!customerId) return toast.error("Pick a customer, or add a new one.")
      customer = { id: customerId }
    } else {
      if (!buyer.email?.trim()) return toast.error("The new customer needs an email address.")
      if (buyer.type === "business" && !buyer.company_name?.trim()) {
        return toast.error("A business customer needs a company name.")
      }
      customer = Object.fromEntries(
        Object.entries(buyer).filter(([, v]) => typeof v === "string" && v.trim() !== "")
      ) as DraftCustomerInput
    }

    const ship = Object.fromEntries(
      Object.entries(address).filter(([, v]) => v.trim() !== "")
    )

    try {
      const { draft_order } = await mutateAsync({
        customer,
        items: built.items,
        ...(Object.keys(ship).length ? { shipping_address: ship } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      toast.success("Draft saved")
      navigate(`/orders/drafts/${draft_order.id}`, { replace: true })
    } catch (e: any) {
      toast.error(e?.message ?? "Couldn't save the draft.")
    }
  }

  return (
    <RouteFocusModal>
      <RouteFocusModal.Header>
        <div className="flex items-center justify-end gap-x-2">
          <Button size="small" onClick={submit} isLoading={isPending}>
            Save draft
          </Button>
        </div>
      </RouteFocusModal.Header>
      <RouteFocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto">
        <div className="flex w-full max-w-[720px] flex-col gap-y-8 px-6 py-12">
          <div>
            <Heading>New draft order</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              For your own customer. Nothing is charged until you turn it into an order and
              take payment.
            </Text>
          </div>

          {/* Buyer */}
          <section className="flex flex-col gap-y-3">
            <Heading level="h2">Customer</Heading>
            <RadioGroup
              value={buyerMode}
              onValueChange={(v) => setBuyerMode(v as "existing" | "new")}
              className="flex gap-x-6"
            >
              <label className="flex items-center gap-x-2">
                <RadioGroup.Item value="existing" />
                <Text size="small">One of my customers</Text>
              </label>
              <label className="flex items-center gap-x-2">
                <RadioGroup.Item value="new" />
                <Text size="small">A new customer</Text>
              </label>
            </RadioGroup>
            {buyerMode === "existing" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  placeholder="Search by name or email"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <Select value={customerId} onValueChange={setCustomerId}>
                  <Select.Trigger>
                    <Select.Value placeholder="Pick a customer" />
                  </Select.Trigger>
                  <Select.Content>
                    {customers.map((c: any) => (
                      <Select.Item key={c.id} value={c.id}>
                        {[c.first_name, c.last_name].filter(Boolean).join(" ") || c.email}
                        {c.company_name ? ` · ${c.company_name}` : ""}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-y-1 sm:col-span-2">
                  <Label size="small">Buying as</Label>
                  <Select
                    value={buyer.type ?? "individual"}
                    onValueChange={(v) =>
                      setBuyer((b) => ({ ...b, type: v as "individual" | "business" }))
                    }
                  >
                    <Select.Trigger>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value="individual">A person</Select.Item>
                      <Select.Item value="business">A business</Select.Item>
                    </Select.Content>
                  </Select>
                </div>
                {(
                  [
                    ["email", "Email"],
                    ["phone", "Phone"],
                    ["first_name", "First name"],
                    ["last_name", "Last name"],
                    ...(buyer.type === "business"
                      ? ([
                          ["company_name", "Company name"],
                          ["gstin", "GSTIN (optional)"],
                        ] as const)
                      : []),
                  ] as const
                ).map(([k, label]) => (
                  <div key={k} className="flex flex-col gap-y-1">
                    <Label size="small">{label}</Label>
                    <Input
                      value={(buyer as any)[k] ?? ""}
                      onChange={(e) => setBuyer((b) => ({ ...b, [k]: e.target.value }))}
                    />
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Lines */}
          <section className="flex flex-col gap-y-3">
            <Heading level="h2">Items</Heading>
            <div className="flex flex-col gap-y-2">
              {lines.map((l) => (
                <div key={l.key} className="flex items-end gap-x-2">
                  <div className="flex flex-1 flex-col gap-y-1">
                    <Label size="small">Item</Label>
                    {l.kind === "variant" ? (
                      <Text size="small" className="py-1.5">
                        {l.label}
                      </Text>
                    ) : (
                      <Input
                        placeholder="Name of the new item"
                        value={l.title}
                        onChange={(e) => update(l.key, { title: e.target.value })}
                      />
                    )}
                  </div>
                  <div className="flex w-20 flex-col gap-y-1">
                    <Label size="small">Qty</Label>
                    <Input
                      type="number"
                      min={1}
                      value={l.quantity}
                      onChange={(e) => update(l.key, { quantity: Number(e.target.value) })}
                    />
                  </div>
                  <div className="flex w-32 flex-col gap-y-1">
                    <Label size="small">Price ({currency.toUpperCase()})</Label>
                    <Input
                      type="number"
                      min={0}
                      placeholder={l.kind === "variant" ? "Catalogue" : ""}
                      value={l.price}
                      onChange={(e) => update(l.key, { price: e.target.value })}
                    />
                  </div>
                  <IconButton
                    variant="transparent"
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  >
                    <Trash />
                  </IconButton>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[260px] flex-1">
                <Select value={pick} onValueChange={addPicked}>
                  <Select.Trigger>
                    <Select.Value placeholder="Add one of your products" />
                  </Select.Trigger>
                  <Select.Content>
                    {variantOptions.map((o) => (
                      <Select.Item key={o.id} value={o.id}>
                        {o.label}
                        {o.price != null ? ` · ${getStylizedAmount(o.price, currency)}` : ""}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              </div>
              <Button
                size="small"
                variant="secondary"
                onClick={() =>
                  setLines((ls) => [
                    ...ls,
                    { key: newKey(), kind: "new", title: "", quantity: 1, price: "" },
                  ])
                }
              >
                Add a new item
              </Button>
            </div>
            <Text size="xsmall" className="text-ui-fg-subtle">
              A price typed on a product changes it for this order only. A new item is added to
              your store with its price.
            </Text>
          </section>

          {/* Ship to */}
          <section className="flex flex-col gap-y-3">
            <Heading level="h2">Ship to (optional)</Heading>
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["address_1", "Address", true],
                  ["address_2", "Address line 2", true],
                  ["city", "City", false],
                  ["province", "State", false],
                  ["postal_code", "PIN / postcode", false],
                  ["country_code", "Country code (e.g. IN)", false],
                ] as const
              ).map(([k, label, wide]) => (
                <div key={k} className={`flex flex-col gap-y-1 ${wide ? "sm:col-span-2" : ""}`}>
                  <Label size="small">{label}</Label>
                  <Input
                    value={address[k] ?? ""}
                    maxLength={k === "country_code" ? 2 : undefined}
                    onChange={(e) => setAddress((a) => ({ ...a, [k]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="flex flex-col gap-y-1">
            <Label size="small">Note (only you see it)</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} />
          </section>
        </div>
      </RouteFocusModal.Body>
    </RouteFocusModal>
  )
}
