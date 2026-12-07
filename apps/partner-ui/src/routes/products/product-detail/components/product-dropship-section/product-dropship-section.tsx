import { HttpTypes } from "@medusajs/types"
import { Badge, Button, Container, Heading, Input, Select, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"

import { makerPlace, useDropshipMakers } from "../../../../../hooks/api/dropship-makers"
import {
  type SupplierPayRule,
  useDisableDropship,
  useEnableDropship,
  useProductDropship,
} from "../../../../../hooks/api/product-dropship"

const CUT_MIN = 15
const CUT_MAX = 20
const DEFAULT_RULE: SupplierPayRule = { mode: "cut", cut_percent: 20 }

const describePay = (rule: SupplierPayRule) =>
  rule.mode === "fixed"
    ? `The maker is paid ₹${rule.amount} a piece.`
    : `You keep ${rule.cut_percent}% of the item price (before tax, after discounts); the maker is paid the rest.`

/** Returns the rule, or an error message when the inputs are not valid. */
const readPay = (mode: string, cut: string, amount: string): SupplierPayRule | string => {
  if (mode === "fixed") {
    const n = Number(amount)
    return n > 0 ? { mode: "fixed", amount: Math.round(n * 100) / 100 } : "Enter the maker's price per piece."
  }
  const c = Number(cut)
  return c >= CUT_MIN && c <= CUT_MAX ? { mode: "cut", cut_percent: c } : `Your cut must be ${CUT_MIN}–${CUT_MAX}%.`
}

/**
 * #2745 — "Ships from the maker". When on, checkout quotes the courier from
 * the supplier's pincode and the label is booked for collection at their
 * workshop, so they ship straight to your buyer.
 */
export const ProductDropshipSection = ({ product }: { product: HttpTypes.AdminProduct }) => {
  const { dropship, isLoading } = useProductDropship(product.id)
  const { producer, makers: suppliers } = useDropshipMakers()
  const [searchParams] = useSearchParams()
  // Arriving from "Find drop-ship makers" preselects that maker.
  const suggested =
    searchParams.get("dropship_maker") ??
    ((product.metadata as any)?.supplier_partner_id as string | undefined)
  const [supplierId, setSupplierId] = useState<string | undefined>(undefined)
  const enable = useEnableDropship(product.id)
  const disable = useDisableDropship(product.id)
  const current = dropship?.supplier_pay ?? DEFAULT_RULE
  const [payMode, setPayMode] = useState<string | undefined>(undefined)
  const [cut, setCut] = useState<string | undefined>(undefined)
  const [amount, setAmount] = useState<string | undefined>(undefined)
  const mode = payMode ?? current.mode
  const cutValue = cut ?? String(current.mode === "cut" ? current.cut_percent : 20)
  const amountValue = amount ?? (current.mode === "fixed" ? String(current.amount) : "")
  const pay = readPay(mode, cutValue, amountValue)

  if (isLoading) return null
  // Only producers sell other makers' work; keep the section for anyone already on it.
  if (!dropship && !producer) return null

  const chosen = supplierId ?? (suppliers.some((s) => s.id === suggested) ? suggested : undefined)

  const onEnable = () => {
    if (!chosen) return
    if (typeof pay === "string") return toast.error(pay)
    enable.mutate({ supplier_partner_id: chosen, supplier_pay: pay }, {
      onSuccess: (res) => {
        toast.success(`Now ships from ${res.dropship.supplier_name}`)
        if (res.pickup.error) {
          toast.warning(
            `Courier pickup at ${res.dropship.supplier_name} is not registered yet: ${res.pickup.error}`
          )
        }
      },
      onError: (e) => toast.error(e.message),
    })
  }

  const onSavePay = () => {
    if (!dropship) return
    if (typeof pay === "string") return toast.error(pay)
    enable.mutate(
      { supplier_partner_id: dropship.supplier_partner_id, supplier_pay: pay },
      {
        onSuccess: () => {
          toast.success("Maker's pay saved. Orders already accepted keep their old figure.")
          setPayMode(undefined)
          setCut(undefined)
          setAmount(undefined)
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  const payFields = (
    <div className="flex flex-col gap-y-2">
      <Text size="small" weight="plus">
        Maker's pay
      </Text>
      <Select value={mode} onValueChange={setPayMode}>
        <Select.Trigger>
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          <Select.Item value="cut">I keep a cut of the price</Select.Item>
          <Select.Item value="fixed">Fixed price per piece</Select.Item>
        </Select.Content>
      </Select>
      {mode === "fixed" ? (
        <Input
          type="number"
          min={1}
          placeholder="₹ per piece"
          value={amountValue}
          onChange={(e) => setAmount(e.target.value)}
        />
      ) : (
        <Input
          type="number"
          min={CUT_MIN}
          max={CUT_MAX}
          value={cutValue}
          onChange={(e) => setCut(e.target.value)}
        />
      )}
      <Text size="xsmall" className="text-ui-fg-subtle">
        {typeof pay === "string" ? pay : describePay(pay)} We pay the maker once the courier has the parcel.
      </Text>
    </div>
  )

  const onDisable = () =>
    disable.mutate(undefined, {
      onSuccess: () => toast.success("Ships from your own warehouse again"),
      onError: (e) => toast.error(e.message),
    })

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">Ships from the maker</Heading>
        {dropship ? <Badge color="green" size="2xsmall">On</Badge> : <Badge size="2xsmall">Off</Badge>}
      </div>
      <div className="flex flex-col gap-y-3 px-6 py-4">
        {dropship ? (
          <>
            <Text size="small" className="text-ui-fg-subtle">
              {dropship.supplier_name} ships this straight to your buyer. Checkout quotes the courier from their
              workshop, and the label is booked for collection there.
            </Text>
            {payFields}
            <Button
              size="small"
              variant="secondary"
              disabled={typeof pay === "string"}
              isLoading={enable.isPending}
              onClick={onSavePay}
            >
              Save maker's pay
            </Button>
            <Button size="small" variant="secondary" isLoading={disable.isPending} onClick={onDisable}>
              Ship from my warehouse instead
            </Button>
          </>
        ) : (
          <>
            <Text size="small" className="text-ui-fg-subtle">
              Selling a maker's work? Let them ship it straight to your buyer. Checkout will quote the courier from
              their workshop.
            </Text>
            <Select value={chosen} onValueChange={setSupplierId}>
              <Select.Trigger>
                <Select.Value placeholder="Choose the maker" />
              </Select.Trigger>
              <Select.Content>
                {suppliers.map((s) => (
                  <Select.Item key={s.id} value={s.id}>
                    {makerPlace(s) ? `${s.name} · ${makerPlace(s)}` : s.name}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
            <Text size="small" className="text-ui-fg-subtle">
              Not sure who?{" "}
              <Link to="/products/dropship-makers" className="text-ui-fg-interactive">
                Browse makers
              </Link>{" "}
              to see where they ship from, what they make and how they ship.
            </Text>
            {payFields}
            <Button size="small" disabled={!chosen || typeof pay === "string"} isLoading={enable.isPending} onClick={onEnable}>
              Ship from this maker
            </Button>
          </>
        )}
      </div>
    </Container>
  )
}
