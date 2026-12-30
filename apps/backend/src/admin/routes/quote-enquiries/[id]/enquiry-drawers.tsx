import { Button, Drawer, Input, Label, Select, StatusBadge, Text, Textarea, toast } from "@medusajs/ui"
import { useEffect, useMemo, useState } from "react"

import { AdminEnquiry, EnquiryStatus, useUpdateQuoteEnquiry } from "../../../hooks/api/quote-enquiries"
import { PartnerCombobox } from "../../quotes/briefs/create/partner-combobox"
import {
  PartnerPick,
  nextSupplierIds,
  parseCountry,
  parseEmail,
  parseQuantity,
  splitSuppliers,
  supplierChangeSummary,
} from "../lib/enquiry-form"
import { ENQUIRY_STATUS, SUPPLIER_STATUS } from "../lib/status"

/** Edit the enquiry's own fields and its status (#2856). */
export const EditEnquiryDrawer = ({
  enquiry: e,
  open,
  onClose,
}: {
  enquiry: AdminEnquiry
  open: boolean
  onClose: () => void
}) => {
  const save = useUpdateQuoteEnquiry(e.id)
  const [title, setTitle] = useState("")
  const [details, setDetails] = useState("")
  const [quantity, setQuantity] = useState("")
  const [country, setCountry] = useState("")
  const [forCustomer, setForCustomer] = useState("")
  const [customerEmail, setCustomerEmail] = useState("")
  const [customerPhone, setCustomerPhone] = useState("")
  const [shipAddress, setShipAddress] = useState("")
  const [shipCity, setShipCity] = useState("")
  const [shipPostcode, setShipPostcode] = useState("")
  const [status, setStatus] = useState<EnquiryStatus>("open")

  useEffect(() => {
    if (!open) return
    setTitle(e.title)
    setDetails(e.details ?? "")
    setQuantity(e.quantity != null ? String(e.quantity) : "")
    setCountry(e.destination_country_code ?? "")
    setForCustomer(e.for_customer_name ?? "")
    setCustomerEmail(e.for_customer_email ?? "")
    setCustomerPhone(e.for_customer_phone ?? "")
    setShipAddress(e.ship_to_address_1 ?? "")
    setShipCity(e.ship_to_city ?? "")
    setShipPostcode(e.ship_to_postal_code ?? "")
    setStatus(e.status)
  }, [open, e.id])

  const qty = parseQuantity(quantity)
  const cc = parseCountry(country)
  const email = parseEmail(customerEmail)
  const error = !title.trim()
    ? "Title can't be empty"
    : Number.isNaN(qty)
      ? "Quantity must be a whole number above 0"
      : cc === undefined
        ? "Use a two-letter country code, e.g. in or au"
        : email === undefined
          ? "The customer's email doesn't look like an email"
          : null

  const submit = () =>
    save.mutate(
      {
        title: title.trim(),
        details: details.trim() || null,
        quantity: qty,
        destination_country_code: cc ?? null,
        for_customer_name: forCustomer.trim() || null,
        for_customer_email: email ?? null,
        for_customer_phone: customerPhone.trim() || null,
        ship_to_address_1: shipAddress.trim() || null,
        ship_to_city: shipCity.trim() || null,
        ship_to_postal_code: shipPostcode.trim() || null,
        status,
      },
      {
        onSuccess: () => {
          toast.success("Buying request saved")
          onClose()
        },
        onError: (err) => toast.error(err.message),
      }
    )

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Edit buying request</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Title
            </Label>
            <Input value={title} onChange={(ev) => setTitle(ev.target.value)} />
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Details
            </Label>
            <Textarea rows={5} value={details} onChange={(ev) => setDetails(ev.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                Quantity
              </Label>
              <Input type="number" min={1} step={1} value={quantity} onChange={(ev) => setQuantity(ev.target.value)} />
            </div>
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                Ships to (country)
              </Label>
              <Input maxLength={2} placeholder="in" value={country} onChange={(ev) => setCountry(ev.target.value)} />
            </div>
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              For their customer
            </Label>
            <Input placeholder="Richa" value={forCustomer} onChange={(ev) => setForCustomer(ev.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                Customer's email
              </Label>
              <Input
                type="email"
                placeholder="richa@example.com"
                value={customerEmail}
                onChange={(ev) => setCustomerEmail(ev.target.value)}
              />
            </div>
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                Customer's phone
              </Label>
              <Input value={customerPhone} onChange={(ev) => setCustomerPhone(ev.target.value)} />
            </div>
          </div>
          <Text size="xsmall" className="text-ui-fg-subtle">
            With the customer's email, quotes sent from now on go to the customer, who pays the supplier directly. Blank:
            they go to the producer. Quotes already sent keep who they went to.
          </Text>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Ships to (street address)
            </Label>
            <Input value={shipAddress} onChange={(ev) => setShipAddress(ev.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                Ships to (city)
              </Label>
              <Input value={shipCity} onChange={(ev) => setShipCity(ev.target.value)} />
            </div>
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                Ships to (postcode)
              </Label>
              <Input value={shipPostcode} onChange={(ev) => setShipPostcode(ev.target.value)} />
            </div>
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Status
            </Label>
            <Select size="small" value={status} onValueChange={(v) => setStatus(v as EnquiryStatus)}>
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                {Object.entries(ENQUIRY_STATUS)
                  // Only the buyer's payment sets or ends this one.
                  .filter(([value]) => value !== "awaiting_deposit")
                  .map(([value, s]) => (
                  <Select.Item key={value} value={value}>
                    {s.label}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
            <Text size="small" className="text-ui-fg-subtle">
              {e.deposit?.status === "held" && !e.quotes?.length
                ? "Closing or cancelling before anyone has quoted refunds the buyer's deposit."
                : "Only an open buying request takes new quotes, and only then can the producer edit it."}
            </Text>
          </div>
          {error && (
            <Text size="small" className="text-ui-fg-error">
              {error}
            </Text>
          )}
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" size="small">
              Cancel
            </Button>
          </Drawer.Close>
          <Button size="small" onClick={submit} isLoading={save.isPending} disabled={!!error || save.isPending}>
            Save
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

/**
 * Change who is invited. Suppliers who already quoted or declined stay on the
 * enquiry whatever is picked here (the server keeps them), so they are shown
 * as fixed and only the still-invited ones can be removed.
 */
export const EditSuppliersDrawer = ({
  enquiry: e,
  open,
  onClose,
}: {
  enquiry: AdminEnquiry
  open: boolean
  onClose: () => void
}) => {
  const save = useUpdateQuoteEnquiry(e.id)
  const { locked, editable } = useMemo(() => splitSuppliers(e.suppliers), [e.suppliers])
  const [picked, setPicked] = useState<PartnerPick[]>([])

  useEffect(() => {
    if (!open) return
    setPicked(
      editable.map((s) => ({ id: s.supplier_partner_id, name: s.supplier_partner?.name ?? s.supplier_partner_id }))
    )
  }, [open, e.id])

  const ids = nextSupplierIds(e.suppliers, picked, e.buyer_partner_id ?? "")
  const { added, removed } = supplierChangeSummary(e.suppliers, ids)
  const nameOf = (id: string) =>
    picked.find((p) => p.id === id)?.name ??
    e.suppliers.find((s) => s.supplier_partner_id === id)?.supplier_partner?.name ??
    id
  const error = !ids.length ? "Keep at least one supplier" : null

  const submit = () =>
    save.mutate(
      { supplier_partner_ids: ids },
      {
        onSuccess: () => {
          toast.success("Suppliers updated")
          onClose()
        },
        onError: (err) => toast.error(err.message),
      }
    )

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Edit suppliers</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">
            Add or remove invited suppliers. Suppliers who already quoted or declined stay on the enquiry: their quote or
            answer is kept, so they can't be removed here.
          </Text>

          {locked.length > 0 && (
            <div className="flex flex-col gap-y-2">
              <Label size="small" weight="plus">
                Stay on the buying request
              </Label>
              {locked.map((s) => {
                const ss = SUPPLIER_STATUS[s.status]
                return (
                  <div key={s.id} className="flex items-center justify-between">
                    <Text size="small">{s.supplier_partner?.name ?? s.supplier_partner_id}</Text>
                    <StatusBadge color={ss?.color ?? "grey"}>{ss?.label ?? s.status}</StatusBadge>
                  </div>
                )
              })}
            </div>
          )}

          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus">
              Invited
            </Label>
            <PartnerCombobox
              value={picked}
              onChange={setPicked}
              exclude={[...(e.buyer_partner_id ? [e.buyer_partner_id] : []), ...locked.map((s) => s.supplier_partner_id)]}
              placeholder="Search suppliers"
              showPicked
            />
            {e.buyer_partner_id ? (
              <Text size="small" className="text-ui-fg-muted">
                The producer ({e.buyer_partner?.name ?? e.buyer_partner_id}) can't be a supplier on its own enquiry.
              </Text>
            ) : null}
          </div>

          {(added.length > 0 || removed.length > 0) && (
            <div className="flex flex-col gap-y-1">
              {added.length > 0 && <Text size="small">Will invite: {added.map(nameOf).join(", ")}</Text>}
              {removed.length > 0 && <Text size="small">Will remove: {removed.map(nameOf).join(", ")}</Text>}
            </div>
          )}
          {error && (
            <Text size="small" className="text-ui-fg-error">
              {error}
            </Text>
          )}
        </Drawer.Body>
        <Drawer.Footer>
          <Drawer.Close asChild>
            <Button variant="secondary" size="small">
              Cancel
            </Button>
          </Drawer.Close>
          <Button
            size="small"
            onClick={submit}
            isLoading={save.isPending}
            disabled={!!error || save.isPending || (!added.length && !removed.length)}
          >
            Save
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
