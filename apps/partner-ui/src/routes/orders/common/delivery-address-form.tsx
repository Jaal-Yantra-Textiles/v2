import { Button, Input, Label, Select, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import { useCreatePartnerWarehouse } from "../../../hooks/api/partner-purchases"

/**
 * Where a producer's materials get delivered (#2732). Creates a warehouse:
 * a stock location linked to the partner, no store needed (#2061). Shown in
 * place of the old "Set up your warehouse first. Please contact JYT."
 */
const COUNTRIES = [
  { code: "in", name: "India" },
  { code: "au", name: "Australia" },
  { code: "us", name: "United States" },
  { code: "gb", name: "United Kingdom" },
  { code: "lv", name: "Latvia" },
  { code: "de", name: "Germany" },
  { code: "fr", name: "France" },
  { code: "nl", name: "Netherlands" },
]

export const DeliveryAddressForm = ({
  defaultName,
  onDone,
}: {
  defaultName?: string
  onDone?: () => void
}) => {
  const [f, setF] = useState({
    name: defaultName || "",
    address_1: "",
    address_2: "",
    city: "",
    province: "",
    postal_code: "",
    country_code: "in",
    phone: "",
  })
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((p) => ({ ...p, [k]: e.target.value }))
  const { mutateAsync, isPending } = useCreatePartnerWarehouse()

  const ready = f.address_1.trim() && f.city.trim() && f.postal_code.trim()

  const save = async () => {
    if (!ready) {
      toast.error("Add the street, city and PIN / postcode.")
      return
    }
    const opt = (v: string) => v.trim() || null
    await mutateAsync(
      {
        name: f.name.trim() || "Delivery address",
        address: {
          address_1: f.address_1.trim(),
          address_2: opt(f.address_2),
          city: opt(f.city),
          province: opt(f.province),
          postal_code: opt(f.postal_code),
          country_code: f.country_code,
          phone: opt(f.phone),
          company: opt(f.name),
        },
      },
      {
        onSuccess: () => {
          toast.success("Delivery address saved. You can buy materials now.")
          onDone?.()
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }

  const field = (id: keyof typeof f, label: string, placeholder?: string, type = "text") => (
    <div className="flex flex-col gap-y-1">
      <Label htmlFor={`addr-${id}`} size="xsmall" className="text-ui-fg-subtle">
        {label}
      </Label>
      <Input id={`addr-${id}`} type={type} size="small" value={f[id]} onChange={set(id)} placeholder={placeholder} />
    </div>
  )

  return (
    <div className="flex flex-col gap-y-3">
      <div>
        <Text size="small" weight="plus">Where should materials be delivered?</Text>
        <Text size="xsmall" className="text-ui-fg-subtle">
          Your workshop or studio. You don't need a store for this. Suppliers ship here, and makers send finished
          pieces here.
        </Text>
      </div>
      {field("name", "Name for this address", "e.g. My studio")}
      {field("address_1", "Street address", "House / building, street")}
      {field("address_2", "Area or landmark (optional)")}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {field("city", "City")}
        {field("province", "State / region")}
        {field("postal_code", "PIN / postcode")}
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall" className="text-ui-fg-subtle">Country</Label>
          <Select size="small" value={f.country_code} onValueChange={(v) => setF((p) => ({ ...p, country_code: v }))}>
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              {COUNTRIES.map((c) => (
                <Select.Item key={c.code} value={c.code}>
                  {c.name}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        </div>
      </div>
      {field("phone", "Phone for the courier (optional)", undefined, "tel")}
      <div className="flex justify-end">
        <Button size="small" isLoading={isPending} disabled={!ready} onClick={save}>
          Save delivery address
        </Button>
      </div>
    </div>
  )
}
