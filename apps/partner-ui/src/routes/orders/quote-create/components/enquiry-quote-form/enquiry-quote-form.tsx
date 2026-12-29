import { zodResolver } from "@hookform/resolvers/zod"
import {
  Badge,
  Button,
  Container,
  Heading,
  Input,
  Select,
  Switch,
  Text,
  Textarea,
  toast,
} from "@medusajs/ui"
import { ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { UseFormReturn, useFieldArray, useForm, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Form } from "../../../../../components/common/form"
import { CountrySelect } from "../../../../../components/inputs/country-select"
import { Combobox } from "../../../../../components/inputs/combobox"
import { RouteFocusModal, StackedDrawer } from "../../../../../components/modals"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import type { PartnerEnquiry } from "../../../../../hooks/api/partner-enquiries"
import {
  MintPartnerQuoteResponse,
  QuoteReadiness,
  useMintPartnerQuote,
  useQuoteReadiness,
} from "../../../../../hooks/api/partner-quotes"
import { useProducts } from "../../../../../hooks/api/products"
import { getLocaleAmount } from "../../../../../lib/money-amount-helpers"
import { enquiryQuotesGoTo, enquiryShipTo, requestedQuoteLines } from "../../../common/enquiry-helpers"
import { EnquiryPieces, hasPieces } from "../../../common/enquiry-pieces"
import { QuoteMintedPanel } from "../quote-create-form/quote-minted-panel"
import {
  EnquiryQuoteSchema,
  EnquiryQuoteValues,
  MAX_QUOTE_EXTRAS,
  MissingItem,
  buildExtrasPayload,
  buildMintPayload,
  buildQuoteLines,
  buildReadinessPayload,
  catalogueWeight,
  extraPerPhrase,
  extrasNeeded,
  isDomesticLane,
  matchProductByTitle,
  stillNeeded,
  termsSummary,
} from "./enquiry-quote"

type EnquiryQuoteFormProps = {
  currencies: string[]
  defaultCurrency?: string
  /** ISO-2 of the store's dispatch country, or null when unknown (#1447). */
  originCountryCode?: string | null
  enquiry: PartnerEnquiry
}

type StoreVariant = {
  id: string
  title?: string | null
  weight?: number | null
  prices?: { amount: number; currency_code: string }[] | null
}

type StoreProduct = {
  id: string
  title?: string | null
  thumbnail?: string | null
  weight?: number | null
  variants?: StoreVariant[] | null
}

type FormApi = UseFormReturn<EnquiryQuoteValues>

const READINESS_DEBOUNCE_MS = 600

const money = (amount: number, currency: string | null | undefined) => {
  if (!currency) return String(amount)
  try {
    return getLocaleAmount(amount, currency)
  } catch {
    return `${amount} ${currency.toUpperCase()}`
  }
}

const countryName = (code: string) => {
  const upper = code.toUpperCase()
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(upper) ?? upper
  } catch {
    return upper
  }
}

/** Number input → form value: blank is "no value", never a zero. */
const toNumberOr = <T extends null | undefined>(raw: string, blank: T) =>
  raw === "" ? blank : Number(raw)

/**
 * #2856 — a supplier answering a buying request, on ONE page.
 *
 * The tabbed wizard is built for a partner quoting a buyer of their own. Here
 * the buyer, the destination and the quantity are already decided by the
 * request, so the page asks only what the supplier knows: which piece, at what
 * price, how heavy, and on what terms — with the courier price worked out live
 * as they type, and a "still needed" line saying what blocks sending.
 *
 * 🔑 The quote is addressed to the PRODUCER (the enquiry's buyer partner), who
 * pays the supplier. Their end customer is shown for context only.
 */
export const EnquiryQuoteForm = ({
  currencies,
  defaultCurrency,
  originCountryCode,
  enquiry,
}: EnquiryQuoteFormProps) => {
  const { t } = useTranslation()

  /**
   * 🔴 The minted token is returned ONCE. A successful send swaps the page for
   * the panel holding it, exactly as the wizard does.
   */
  const [minted, setMinted] = useState<MintPartnerQuoteResponse | null>(null)
  const [termsOpen, setTermsOpen] = useState(false)

  const producerName =
    enquiry.buyer_partner?.name ??
    String(t("quotes.enquiryForm.theProducer", "the producer"))

  /**
   * With the customer's email on the request, the quote goes to HER (the
   * backend addresses it; nothing here can redirect it): she accepts and pays
   * you directly. Otherwise it goes to the producer, as before.
   */
  const toCustomer = enquiryQuotesGoTo(enquiry) === "customer"
  const customerName =
    enquiry.for_customer_name?.trim() ||
    enquiry.for_customer_email?.trim() ||
    String(t("quotes.enquiryForm.theCustomer", "their customer"))
  /** Who the page names as the quote's recipient. */
  const recipientName = toCustomer ? customerName : producerName

  /** Sent by a buyer from this shop (#2984): there is no producer to name. */
  const fromShop = enquiry.from_shop === true
  // A maker JYT invites later does not sell this shop's pieces: they pick their own.
  const [asked] = useState(() => requestedQuoteLines(enquiry))

  const storeCurrency = (defaultCurrency ?? currencies[0] ?? "inr").toLowerCase()

  const form = useForm<EnquiryQuoteValues>({
    defaultValues: {
      // Blank = the producer's own email, filled by the backend (#2856).
      buyer_email: "",
      enquiry_id: enquiry.id,
      // A customer-addressed quote takes her name from the request, and no
      // company: the producer's company on her quote would be wrong.
      recipient_name: "",
      recipient_company: fromShop ? enquiry.for_customer_company ?? "" : toCustomer ? "" : enquiry.buyer_partner?.name ?? "",
      buyer_tax_id: fromShop ? enquiry.for_customer_tax_id ?? "" : "",
      buyer_tax_id_type: "",
      partner_note: "",
      destination_country_code:
        enquiry.destination_country_code?.toLowerCase() || "in",
      destination_postal_code: enquiry.ship_to_postal_code ?? "",
      destination_city: enquiry.ship_to_city ?? "",
      currency_code: defaultCurrency ?? currencies[0] ?? "inr",
      ttl_days: 14,
      lines: [
        {
          product_id: "",
          variant_id: "",
          quantity: enquiry.quantity ?? null,
          override: null,
          unit_weight_grams: null,
        },
      ],
      ready_in_days: null,
      freight_mode: "auto",
      // Never prefilled: an extra is the supplier's offer, typed by them.
      extras: [],
      // Never defaulted on — see the wizard's buyer step (#1447).
      duties_prepaid: false,
      duty_rate_percent: null,
      import_tax_rate_percent: null,
      ddp_fee_total: null,
      duty_basis: null,
    },
    resolver: zodResolver(EnquiryQuoteSchema),
  })

  const lineArray = useFieldArray({ control: form.control, name: "lines" })
  const extraArray = useFieldArray({ control: form.control, name: "extras" })

  const { products: rawProducts, isPending: productsPending } = useProducts()
  const products = useMemo(
    () =>
      ((rawProducts ?? []) as StoreProduct[]).filter(
        (p) => (p.variants ?? []).length > 0
      ),
    [rawProducts]
  )

  const variantIndex = useMemo(() => {
    const map = new Map<string, { product: StoreProduct; variant: StoreVariant }>()
    for (const product of products) {
      for (const variant of product.variants ?? []) {
        map.set(variant.id, { product, variant })
      }
    }
    return map
  }, [products])

  /**
   * Preselect the one product whose title obviously matches the request —
   * once, and only into an untouched first line.
   */
  const preselected = useRef(false)
  useEffect(() => {
    if (preselected.current || !products.length) return
    preselected.current = true
    if (form.getValues("lines.0.product_id")) return
    const mine = asked.filter((l) => products.some((p) => p.variants?.some((v) => v.id === l.variant_id)))
    if (mine.length) {
      lineArray.replace(mine.map((l) => ({ ...l, override: null, unit_weight_grams: null })))
      return
    }
    const match = matchProductByTitle(enquiry.title, products)
    if (!match) return
    form.setValue("lines.0.product_id", match.id)
    const variants = match.variants ?? []
    if (variants.length === 1) {
      form.setValue("lines.0.variant_id", variants[0].id)
    }
  }, [products, enquiry.title, form, asked, lineArray])

  const values = useWatch({ control: form.control }) as EnquiryQuoteValues
  const lines = values.lines ?? []

  const domestic = isDomesticLane(
    originCountryCode,
    values.destination_country_code,
    values.currency_code
  )

  /**
   * A lane that turns domestic drops the import-cost answers: the section is
   * hidden, and a DDP promise left behind would fail validation on a field the
   * partner can no longer see.
   */
  useEffect(() => {
    if (domestic && form.getValues("duties_prepaid")) {
      form.setValue("duties_prepaid", false)
      form.setValue("duty_rate_percent", null)
      form.setValue("import_tax_rate_percent", null)
      form.setValue("ddp_fee_total", null)
      form.setValue("duty_basis", null)
    }
  }, [domestic, form])

  const rateOnFile = (variantId: string): number | null => {
    const prices = variantIndex.get(variantId)?.variant.prices ?? []
    const hit = prices.find(
      (p) => String(p.currency_code).toLowerCase() === storeCurrency
    )
    return hit && typeof hit.amount === "number" ? hit.amount : null
  }

  const lineInfo = (variantId: string) => {
    const hit = variantIndex.get(variantId)
    const productTitle = hit?.product.title ?? ""
    const multi = (hit?.product.variants ?? []).length > 1
    return {
      weightKnown: catalogueWeight(hit?.variant, hit?.product) !== null,
      priceKnown: rateOnFile(variantId) !== null,
      title:
        multi && hit?.variant.title
          ? `${productTitle} (${hit.variant.title})`
          : productTitle,
    }
  }

  const missing = stillNeeded(values, lineInfo)


  /**
   * #1445 — the courier price, worked out live.
   *
   * Debounced, and only once nothing is missing: the preflight prices every
   * line and asks a carrier, which is not a thing to fire per keystroke or
   * against a half-filled basket. A response for an older basket is ignored.
   */
  const { mutateAsync: checkLive } = useQuoteReadiness()
  const [live, setLive] = useState<{
    key: string
    readiness: QuoteReadiness | null
    failed: boolean
  } | null>(null)
  const latestKey = useRef("")

  const readinessKey = missing.length
    ? ""
    : JSON.stringify(buildReadinessPayload(values))

  useEffect(() => {
    latestKey.current = readinessKey
    if (!readinessKey) {
      return
    }
    const timer = setTimeout(async () => {
      try {
        const result = await checkLive(JSON.parse(readinessKey))
        if (latestKey.current === readinessKey) {
          setLive({ key: readinessKey, readiness: result.readiness, failed: false })
        }
      } catch {
        if (latestKey.current === readinessKey) {
          setLive({ key: readinessKey, readiness: null, failed: true })
        }
      }
    }, READINESS_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [readinessKey, checkLive])

  const current = live && live.key === readinessKey ? live : null
  const readiness = current?.readiness ?? null
  const working = !!readinessKey && !current

  const { mutateAsync: mint, isPending: minting } = useMintPartnerQuote()
  const { mutateAsync: checkOnSubmit, isPending: submitChecking } =
    useQuoteReadiness()

  const handleSubmit = form.handleSubmit(
    async (data) => {
      const laneDomestic = isDomesticLane(
        originCountryCode,
        data.destination_country_code,
        data.currency_code
      )
      const payload = buildMintPayload(data, { domestic: laneDomestic })

      if (!payload.lines.length) {
        toast.error(
          t(
            "quotes.create.noLines",
            "Set a quantity on at least one variant — a quote with no lines has nothing to price."
          )
        )
        return
      }

      // Preflight before anything is created, as the wizard does.
      let assessed: QuoteReadiness | null = null
      try {
        const result = await checkOnSubmit(buildReadinessPayload(data))
        assessed = result.readiness
        setLive({
          key: JSON.stringify(buildReadinessPayload(data)),
          readiness: result.readiness,
          failed: false,
        })
      } catch {
        // 🔑 A preflight that cannot run must not block the send: the mint
        // runs the same assessor as its first step.
        assessed = null
      }

      if (assessed && !assessed.ready) {
        toast.error(
          t(
            "quotes.enquiryForm.blockedToast",
            "This quote cannot be sent yet — see Delivery for the reasons."
          )
        )
        return
      }

      await mint(payload, {
        onSuccess: (result) => {
          toast.success(
            toCustomer
              ? t("quotes.create.enquiryCustomerSuccessToast", "Quote sent to {{name}}.", {
                  name: customerName,
                })
              : t("quotes.create.enquirySuccessToast", "Quote sent to the producer.")
          )
          setMinted(result)
        },
        onError: (error) => {
          toast.error(error.message)
        },
      })
    },
    (errors) => {
      const first = Object.values(errors)[0] as
        | { message?: string }
        | Array<Record<string, { message?: string }> | undefined>
        | undefined
      let message: string | undefined
      if (Array.isArray(first)) {
        const row = first.find(Boolean)
        message = row ? Object.values(row)[0]?.message : undefined
      } else {
        message = first?.message
      }
      toast.error(
        message ||
          String(t("quotes.enquiryForm.invalid", "Check the highlighted fields."))
      )
    }
  )

  if (minted) {
    return (
      <QuoteMintedPanel
        result={minted}
        // To the customer: the ordinary panel (emailed? copy the link) — she
        // has no app; the link in her email is how she accepts.
        enquiry={toCustomer ? null : { id: enquiry.id, producerName }}
      />
    )
  }

  /* ---------------------------------------------------------------- summary */

  const builtLines = buildQuoteLines(lines)
  const summaryLines = builtLines.map((l) => {
    const unit = l.override_unit_amount ?? rateOnFile(l.variant_id)
    return {
      variant_id: l.variant_id,
      title: lineInfo(l.variant_id).title,
      quantity: l.quantity,
      unit,
      subtotal: unit !== null ? unit * l.quantity : null,
    }
  })
  const goodsKnown = summaryLines.every((l) => l.subtotal !== null)
  const goodsTotal = summaryLines.reduce((acc, l) => acc + (l.subtotal ?? 0), 0)

  const freight: { amount: number; currency: string } | null =
    values.freight_mode === "hand"
      ? typeof values.freight_override_amount === "number" &&
        values.freight_override_amount > 0
        ? {
            amount: values.freight_override_amount,
            currency: String(values.currency_code).toLowerCase(),
          }
        : null
      : readiness?.freight.chosen
        ? {
            amount: readiness.freight.chosen.amount,
            currency: readiness.freight.chosen.currency_code.toLowerCase(),
          }
        : null

  const freightInStoreCurrency = !!freight && freight.currency === storeCurrency
  const blockingIssues = (readiness?.issues ?? []).filter(
    (i) => i.severity === "blocking"
  )

  const missingLabel = (m: MissingItem) => {
    switch (m.code) {
      case "product":
        return t("quotes.enquiryForm.missing.product", "a product")
      case "quantity":
        return t("quotes.enquiryForm.missing.quantity", "a quantity")
      case "weight":
        return t("quotes.enquiryForm.missing.weight", "weight of one {{title}}", {
          title: m.title || t("quotes.enquiryForm.piece", "piece"),
        })
      case "price":
        return t("quotes.enquiryForm.missing.price", "your price for {{title}}", {
          title: m.title || t("quotes.enquiryForm.piece", "piece"),
        })
      case "destination":
        return t(
          "quotes.enquiryForm.missing.destination",
          "ship-to postcode or city"
        )
      case "freight":
        return t("quotes.enquiryForm.missing.freight", "the freight amount")
    }
  }

  // Kept out of `missing` on purpose: a half-typed extra must not stop the
  // courier price being worked out, only the send.
  const extraMissing = extrasNeeded(values.extras)
  const stillNeededText = [
    ...missing.map(missingLabel),
    ...extraMissing.map((m) =>
      m.label
        ? t("quotes.enquiryForm.missing.extraNamed", "price and unit for the extra \"{{label}}\"", {
            label: m.label,
          })
        : t("quotes.enquiryForm.missing.extra", "a name for each extra")
    ),
    ...(blockingIssues.length
      ? [
          t(
            "quotes.enquiryForm.missing.courier",
            "fix the delivery problems above"
          ),
        ]
      : []),
  ].join(", ")

  const canSend = !missing.length && !extraMissing.length && !blockingIssues.length
  const summaryExtras = buildExtrasPayload(values.extras)
  const quoteCurrency = String(values.currency_code || storeCurrency).toLowerCase()

  const shipTo = enquiryShipTo(enquiry)

  const destinationUpper = String(values.destination_country_code || "").toUpperCase()

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={handleSubmit} className="flex h-full flex-col">
        <RouteFocusModal.Header>
          <div className="flex w-full min-w-0 items-center justify-between gap-x-4">
            <div className="flex min-w-0 flex-col">
              <Text size="xsmall" className="text-ui-fg-subtle">
                {t("quotes.enquiryForm.crumb", "Quotes & requests › Buying request")}
              </Text>
              <Text size="base" weight="plus" className="truncate">
                {t("quotes.enquiryForm.title", "Quote for {{producer}}: {{title}}", {
                  producer: recipientName,
                  title: enquiry.title,
                })}
              </Text>
            </div>
            <Badge
              size="2xsmall"
              color={enquiry.status === "open" ? "green" : "grey"}
              className="shrink-0"
            >
              {enquiry.status === "open"
                ? t("quotes.enquiryForm.openAsked", "Open · asked {{date}}", {
                    date: new Date(enquiry.created_at).toLocaleDateString(
                      undefined,
                      { day: "numeric", month: "short" }
                    ),
                  })
                : enquiry.status}
            </Badge>
          </div>
        </RouteFocusModal.Header>

        <RouteFocusModal.Body className="bg-ui-bg-subtle size-full overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[1216px] flex-col gap-4 p-3 md:p-8 lg:flex-row lg:items-start">
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              {/* 1 — The request */}
              <Section number={1} title={t("quotes.enquiryForm.request", "The request")}
                aside={t("quotes.enquiryForm.filledIn", "filled in for you")}>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {toCustomer ? (
                    <Fact
                      label={t("quotes.enquiryForm.goesTo", "Quote goes to")}
                      value={
                        enquiry.for_customer_email?.trim() &&
                        enquiry.for_customer_email.trim() !== customerName
                          ? `${customerName} (${enquiry.for_customer_email.trim()})`
                          : customerName
                      }
                      hint={
                        fromShop
                          ? t("quotes.enquiryForm.buyerPaysYou", "Asked from your shop. Accepts and pays you directly")
                          : t(
                              "quotes.enquiryForm.customerPaysYou",
                              "{{producer}}'s customer. Accepts and pays you directly",
                              { producer: producerName }
                            )
                      }
                    />
                  ) : (
                    <Fact
                      label={t("quotes.enquiryForm.goesTo", "Quote goes to")}
                      value={producerName}
                      hint={t("quotes.enquiryForm.paysYou", "Pays you")}
                    />
                  )}
                  {!toCustomer && enquiry.for_customer_name?.trim() ? (
                    <Fact
                      label={t("quotes.enquiryForm.forCustomer", "For their customer")}
                      value={enquiry.for_customer_name.trim()}
                      hint={t(
                        "quotes.enquiryForm.neverSees",
                        "Never sees your price"
                      )}
                    />
                  ) : null}
                  <Fact
                    label={t("quotes.enquiryForm.shipTo", "Ship to")}
                    value={
                      shipTo
                        ? shipTo
                        : t("quotes.enquiryForm.shipToUnknown", "Not given yet")
                    }
                    hint={
                      enquiry.for_customer_name?.trim()
                        ? t("quotes.enquiryForm.straightTo", "Straight to {{name}}", {
                            name: enquiry.for_customer_name.trim(),
                          })
                        : undefined
                    }
                  />
                </div>
                {enquiry.details?.trim() ? (
                  <Text size="small" className="text-ui-fg-subtle whitespace-pre-wrap break-words">
                    {enquiry.details.trim()}
                  </Text>
                ) : null}
                {hasPieces(enquiry) ? <AskedDrawer enquiry={enquiry} /> : null}
                {!enquiry.lines?.length && enquiry.quantity !== null && enquiry.quantity !== undefined ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("quotes.create.enquiryQuantity", "They asked for {{quantity}}.", {
                      quantity: enquiry.quantity,
                    })}
                  </Text>
                ) : null}
              </Section>

              {/* 2 — Your price */}
              <Section number={2} title={t("quotes.enquiryForm.yourPrice", "Your price")}>
                {!productsPending && !products.length ? (
                  <Text size="small" className="text-ui-fg-error">
                    {t(
                      "quotes.enquiryForm.noProducts",
                      "Your store has no products to quote yet. Add the piece to your store first."
                    )}
                  </Text>
                ) : null}
                {lineArray.fields.map((field, index) => (
                  <LineRow
                    key={field.id}
                    form={form}
                    index={index}
                    products={products}
                    storeCurrency={storeCurrency}
                    rateOnFile={rateOnFile}
                    onRemove={
                      lineArray.fields.length > 1
                        ? () => lineArray.remove(index)
                        : undefined
                    }
                  />
                ))}
                <div className="flex flex-col gap-3 md:flex-row md:items-end">
                  <Button
                    type="button"
                    variant="secondary"
                    size="small"
                    className="self-start"
                    onClick={() =>
                      lineArray.append({
                        product_id: "",
                        variant_id: "",
                        quantity: null,
                        override: null,
                        unit_weight_grams: null,
                      })
                    }
                  >
                    {t("quotes.enquiryForm.addProduct", "+ Add another product")}
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <Form.Field
                    control={form.control}
                    name="ready_in_days"
                    render={({ field: { value, onChange, ...rest } }) => (
                      <Form.Item>
                        <Form.Label optional>
                          {t("quotes.enquiryForm.readyIn", "Ready in (days)")}
                        </Form.Label>
                        <Form.Control>
                          <Input
                            type="number"
                            min={1}
                            placeholder="4"
                            value={value ?? ""}
                            onChange={(e) => onChange(toNumberOr(e.target.value, null))}
                            {...rest}
                          />
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                  {currencies.length > 1 ? (
                    <Form.Field
                      control={form.control}
                      name="currency_code"
                      render={({ field: { value, onChange, ref, ...rest } }) => (
                        <Form.Item>
                          <Form.Label>
                            {t("quotes.enquiryForm.currency", "Quote currency")}
                          </Form.Label>
                          <Form.Control>
                            <Select {...rest} value={value} onValueChange={onChange}>
                              <Select.Trigger ref={ref}>
                                <Select.Value />
                              </Select.Trigger>
                              <Select.Content>
                                {currencies.map((c) => (
                                  <Select.Item key={c} value={c}>
                                    {c.toUpperCase()}
                                  </Select.Item>
                                ))}
                              </Select.Content>
                            </Select>
                          </Form.Control>
                        </Form.Item>
                      )}
                    />
                  ) : null}
                </div>
                <ExtrasBlock
                  form={form}
                  fields={extraArray.fields}
                  onAdd={() =>
                    extraArray.append({
                      label: "",
                      amount: null,
                      per: "piece",
                      each_label: "",
                    })
                  }
                  onRemove={(i) => extraArray.remove(i)}
                  canAdd={extraArray.fields.length < MAX_QUOTE_EXTRAS}
                  quoteCurrency={quoteCurrency}
                />
              </Section>

              {/* 3 — Delivery */}
              <Section number={3} title={t("quotes.enquiryForm.delivery", "Delivery")}>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                  <div className="flex flex-col gap-y-2">
                    <Text size="small" weight="plus">
                      {t("quotes.enquiryForm.shipsFrom", "Ships from")}
                    </Text>
                    <Text size="small" className="text-ui-fg-subtle">
                      {originCountryCode
                        ? countryName(originCountryCode)
                        : t("quotes.enquiryForm.originUnknown", "Your store's address")}
                    </Text>
                  </div>
                  <Form.Field
                    control={form.control}
                    name="destination_country_code"
                    render={({ field }) => (
                      <Form.Item>
                        <Form.Label>{t("quotes.enquiryForm.shipToCountry", "Ship to country")}</Form.Label>
                        <Form.Control>
                          <CountrySelect {...field} />
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                  <Form.Field
                    control={form.control}
                    name="destination_city"
                    render={({ field }) => (
                      <Form.Item>
                        <Form.Label optional>{t("fields.city", "City")}</Form.Label>
                        <Form.Control>
                          <Input {...field} value={field.value ?? ""} />
                        </Form.Control>
                      </Form.Item>
                    )}
                  />
                  <Form.Field
                    control={form.control}
                    name="destination_postal_code"
                    render={({ field }) => (
                      <Form.Item>
                        <Form.Label optional>{t("fields.postalCode", "Postal code")}</Form.Label>
                        <Form.Control>
                          <Input {...field} value={field.value ?? ""} />
                        </Form.Control>
                      </Form.Item>
                    )}
                  />
                </div>

                {lineArray.fields.map((field, index) => {
                  const line = lines[index]
                  if (!line?.variant_id) return null
                  const info = lineInfo(line.variant_id)
                  if (info.weightKnown) return null
                  return (
                    <Form.Field
                      key={`w-${field.id}`}
                      control={form.control}
                      name={`lines.${index}.unit_weight_grams`}
                      render={({ field: { value, onChange, ...rest } }) => (
                        <Form.Item>
                          <Form.Label>
                            {t(
                              "quotes.enquiryForm.weightLabel",
                              "Weight of one piece (g) · {{title}}",
                              { title: info.title }
                            )}
                          </Form.Label>
                          <Form.Control>
                            <Input
                              type="number"
                              min={1}
                              step="1"
                              placeholder="250"
                              className="max-w-[240px] border-ui-tag-orange-border bg-ui-tag-orange-bg"
                              value={value ?? ""}
                              onChange={(e) => onChange(toNumberOr(e.target.value, null))}
                              {...rest}
                            />
                          </Form.Control>
                          <Text size="xsmall" className="text-ui-tag-orange-text">
                            {t(
                              "quotes.enquiryForm.noWeightHint",
                              "This product has no weight yet. Type it once; we use it for the courier price."
                            )}
                          </Text>
                          <Form.ErrorMessage />
                        </Form.Item>
                      )}
                    />
                  )
                })}

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="small"
                    variant={values.freight_mode === "auto" ? "primary" : "secondary"}
                    onClick={() => form.setValue("freight_mode", "auto")}
                  >
                    {t("quotes.enquiryForm.freightAuto", "Courier price, worked out")}
                  </Button>
                  <Button
                    type="button"
                    size="small"
                    variant={values.freight_mode === "hand" ? "primary" : "secondary"}
                    onClick={() => form.setValue("freight_mode", "hand")}
                  >
                    {t("quotes.enquiryForm.freightHand", "I'll enter freight")}
                  </Button>
                </div>

                {values.freight_mode === "auto" ? (
                  <div className="flex flex-col gap-y-2">
                    {!readinessKey ? (
                      <Text size="small" className="text-ui-fg-subtle">
                        {t(
                          "quotes.enquiryForm.freightWaiting",
                          "The courier price appears here once the piece, quantity, weight and ship-to are filled in."
                        )}
                      </Text>
                    ) : working ? (
                      <Text size="small" className="text-ui-fg-subtle">
                        {t("quotes.enquiryForm.freightWorking", "Working out the courier price…")}
                      </Text>
                    ) : readiness?.freight.chosen ? (
                      <div className="flex items-center justify-between rounded-lg border border-ui-border-strong px-3 py-2">
                        <Text size="small">
                          {readiness.freight.chosen.name ??
                            t("quotes.enquiryForm.courier", "Courier")}
                          {readiness.freight.total_weight_grams
                            ? ` · ${readiness.freight.total_weight_grams} g`
                            : ""}
                        </Text>
                        <Text size="small" weight="plus">
                          {money(
                            readiness.freight.chosen.amount,
                            readiness.freight.chosen.currency_code
                          )}
                        </Text>
                      </div>
                    ) : current?.failed ? (
                      <Text size="small" className="text-ui-fg-error">
                        {t(
                          "quotes.enquiryForm.freightFailed",
                          "Could not reach the courier just now. It is checked again when you send."
                        )}
                      </Text>
                    ) : readiness?.freight.error ? (
                      <Text size="small" className="text-ui-fg-error">
                        {readiness.freight.error}
                      </Text>
                    ) : null}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Form.Field
                      control={form.control}
                      name="freight_override_amount"
                      render={({ field: { value, onChange, ...rest } }) => (
                        <Form.Item>
                          <Form.Label>
                            {t("quotes.enquiryForm.freightAmount", "Freight ({{currency}})", {
                              currency: String(values.currency_code).toUpperCase(),
                            })}
                          </Form.Label>
                          <Form.Control>
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              value={value ?? ""}
                              onChange={(e) =>
                                onChange(toNumberOr(e.target.value, undefined))
                              }
                              {...rest}
                            />
                          </Form.Control>
                          {/* 🔴 The quote's currency, not the store's — named on purpose. */}
                          <Form.Hint>
                            {t(
                              "quotes.enquiryForm.freightAmountHint",
                              "In {{currency}}, the quote's currency.",
                              { currency: String(values.currency_code).toUpperCase() }
                            )}
                          </Form.Hint>
                          <Form.ErrorMessage />
                        </Form.Item>
                      )}
                    />
                    <Form.Field
                      control={form.control}
                      name="freight_basis"
                      render={({ field }) => (
                        <Form.Item>
                          <Form.Label optional>
                            {t("quotes.fields.freightBasis", "Where that figure came from")}
                          </Form.Label>
                          <Form.Control>
                            <Input
                              placeholder={String(
                                t(
                                  "quotes.enquiryForm.freightBasisPlaceholder",
                                  "e.g. India Post counter price"
                                )
                              )}
                              {...field}
                              value={field.value ?? ""}
                            />
                          </Form.Control>
                          <Form.ErrorMessage />
                        </Form.Item>
                      )}
                    />
                  </div>
                )}

                {blockingIssues.length ? (
                  <ul className="flex flex-col gap-y-1">
                    {blockingIssues.map((issue, i) => (
                      <li key={`${issue.code}-${i}`}>
                        <Text size="small" className="text-ui-fg-error">
                          {issue.message}
                        </Text>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {domestic ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    {t(
                      "quotes.enquiryForm.domestic",
                      "{{country}} to {{country}}: no import duty or VAT number needed.",
                      { country: countryName(destinationUpper || "IN") }
                    )}
                  </Text>
                ) : (
                  <ImportCosts form={form} />
                )}
              </Section>

              {/* 4 — Terms */}
              <Section
                number={4}
                title={t("quotes.enquiryForm.terms", "Terms")}
                action={
                  <Button
                    type="button"
                    size="small"
                    variant="secondary"
                    onClick={() => setTermsOpen((o) => !o)}
                  >
                    {termsOpen
                      ? t("actions.done", "Done")
                      : t("quotes.enquiryForm.change", "Change")}
                  </Button>
                }
              >
                <Text size="small" className="text-ui-fg-subtle">
                  {termsSummary(values)}
                </Text>
                {termsOpen ? <TermsFields form={form} producerName={recipientName} /> : null}
              </Section>
            </div>

            {/* Summary — right column on wide screens, last on a phone. */}
            <Container className="flex w-full flex-col gap-y-3 p-5 lg:sticky lg:top-0 lg:w-[320px] lg:shrink-0">
              <Heading level="h2">{t("quotes.enquiryForm.summary", "Summary")}</Heading>
              {summaryLines.length ? (
                summaryLines.map((l) => (
                  <div key={l.variant_id} className="flex justify-between gap-x-3">
                    <Text size="small" className="min-w-0 break-words">
                      {l.quantity} × {l.title || "—"}
                      {l.unit !== null ? ` × ${money(l.unit, storeCurrency)}` : ""}
                    </Text>
                    <Text size="small" className="shrink-0">
                      {l.subtotal !== null
                        ? money(l.subtotal, storeCurrency)
                        : t("quotes.enquiryForm.priceNeeded", "price needed")}
                    </Text>
                  </div>
                ))
              ) : (
                <Text size="small" className="text-ui-fg-subtle">
                  {t("quotes.enquiryForm.noLinesYet", "Pick a product and a quantity.")}
                </Text>
              )}
              <div className="flex justify-between gap-x-3">
                <Text size="small">{t("quotes.enquiryForm.freight", "Freight")}</Text>
                <Text size="small" className={freight ? undefined : "text-ui-fg-subtle"}>
                  {freight
                    ? money(freight.amount, freight.currency)
                    : values.freight_mode === "auto" && working
                      ? t("quotes.enquiryForm.freightWorkingShort", "working out…")
                      : t("quotes.enquiryForm.freightPending", "not yet")}
                </Text>
              </div>
              <div className="border-ui-border-base flex justify-between gap-x-3 border-t pt-3">
                <Text weight="plus">{t("quotes.enquiryForm.totalSoFar", "Total so far")}</Text>
                <Text weight="plus">
                  {goodsKnown && summaryLines.length
                    ? freight && freightInStoreCurrency
                      ? money(goodsTotal + freight.amount, storeCurrency)
                      : `${money(goodsTotal, storeCurrency)} + ${t(
                          "quotes.enquiryForm.freightLower",
                          "freight"
                        )}`
                    : "—"}
                </Text>
              </div>
              {summaryExtras.length ? (
                <div className="flex flex-col gap-y-1">
                  <Text size="small" weight="plus">
                    {t("quotes.enquiryForm.extrasSummary", "Extras — if they pick them")}
                  </Text>
                  {summaryExtras.map((x, i) => (
                    <div key={i} className="flex justify-between gap-x-3">
                      <Text size="small" className="text-ui-fg-subtle min-w-0 break-words">
                        {x.label}
                      </Text>
                      <Text size="small" className="text-ui-fg-subtle shrink-0">
                        +{money(x.amount, quoteCurrency)}{" "}
                        {t(`quotes.enquiryForm.extraPer.${x.per}`, extraPerPhrase(x), {
                          unit: x.each_label ?? "",
                        })}
                      </Text>
                    </div>
                  ))}
                </div>
              ) : null}
              <Text size="xsmall" className="text-ui-fg-subtle">
                {String(values.currency_code).toLowerCase() !== storeCurrency
                  ? t(
                      "quotes.enquiryForm.convertedNote",
                      "Prices in {{store}}; converted to {{quote}} when sent. Tax is worked out on the quote.",
                      {
                        store: storeCurrency.toUpperCase(),
                        quote: String(values.currency_code).toUpperCase(),
                      }
                    )
                  : t(
                      "quotes.enquiryForm.taxNote",
                      "Tax is worked out on the quote."
                    )}{" "}
                {fromShop
                  ? t(
                      "quotes.enquiryForm.buyerSees",
                      "{{customer}} gets this quote by email and pays you directly. Their deposit comes off what they pay.",
                      { customer: customerName }
                    )
                  : toCustomer
                  ? t(
                      "quotes.enquiryForm.customerSees",
                      "{{customer}} gets this quote by email and pays you directly. {{producer}} sees it too.",
                      { customer: customerName, producer: producerName }
                    )
                  : enquiry.for_customer_name?.trim()
                  ? t(
                      "quotes.enquiryForm.whoSees",
                      "{{producer}} sees this. {{customer}} sees only {{producer}}'s price.",
                      {
                        producer: producerName,
                        customer: enquiry.for_customer_name.trim(),
                      }
                    )
                  : null}
              </Text>
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={!canSend}
                isLoading={minting || submitChecking}
              >
                {t("quotes.enquiryForm.send", "Send quote to {{producer}}", {
                  producer: recipientName,
                })}
              </Button>
              {!canSend ? (
                <Text size="xsmall" className="text-ui-fg-subtle">
                  {t("quotes.enquiryForm.stillNeeded", "Still needed: {{items}}.", {
                    items: stillNeededText,
                  })}
                </Text>
              ) : null}
            </Container>
          </div>
        </RouteFocusModal.Body>

        <RouteFocusModal.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteFocusModal.Close asChild>
              <Button variant="secondary" size="small">
                {t("actions.cancel", "Cancel")}
              </Button>
            </RouteFocusModal.Close>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}

/* -------------------------------------------------------------- pieces */

/**
 * "Extras the buyer can pick": optional add-ons priced in the QUOTE currency.
 * Only the ones the producer ticks at accept are charged.
 */
const ExtrasBlock = ({
  form,
  fields,
  onAdd,
  onRemove,
  canAdd,
  quoteCurrency,
}: {
  form: FormApi
  fields: { id: string }[]
  onAdd: () => void
  onRemove: (index: number) => void
  canAdd: boolean
  quoteCurrency: string
}) => {
  const { t } = useTranslation()
  return (
    <div className="border-ui-border-base flex flex-col gap-y-3 border-t pt-4">
      <div className="flex flex-col gap-y-1">
        <Text size="small" weight="plus">
          {t("quotes.enquiryForm.extras", "Extras the buyer can pick")}
        </Text>
        <Text size="xsmall" className="text-ui-fg-subtle">
          {t(
            "quotes.enquiryForm.extrasHint",
            "Optional. They tick the ones they want when they accept; only those are added to what they pay."
          )}
        </Text>
      </div>
      {fields.map((field, index) => (
        <ExtraRow
          key={field.id}
          form={form}
          index={index}
          quoteCurrency={quoteCurrency}
          onRemove={() => onRemove(index)}
        />
      ))}
      {canAdd ? (
        <Button
          type="button"
          variant="secondary"
          size="small"
          className="self-start"
          onClick={onAdd}
        >
          {t("quotes.enquiryForm.addExtra", "+ Add an extra")}
        </Button>
      ) : null}
    </div>
  )
}

const ExtraRow = ({
  form,
  index,
  quoteCurrency,
  onRemove,
}: {
  form: FormApi
  index: number
  quoteCurrency: string
  onRemove: () => void
}) => {
  const { t } = useTranslation()
  const per = useWatch({ control: form.control, name: `extras.${index}.per` })
  return (
    <div className="bg-ui-bg-subtle flex flex-col gap-3 rounded-lg p-3 md:flex-row md:items-end">
      <Form.Field
        control={form.control}
        name={`extras.${index}.label`}
        render={({ field }) => (
          <Form.Item className="min-w-0 flex-1">
            <Form.Label>{t("quotes.enquiryForm.extraLabel", "Extra")}</Form.Label>
            <Form.Control>
              <Input
                {...field}
                maxLength={120}
                placeholder={String(
                  t("quotes.enquiryForm.extraLabelPlaceholder", "Her own colour")
                )}
              />
            </Form.Control>
          </Form.Item>
        )}
      />
      <Form.Field
        control={form.control}
        name={`extras.${index}.amount`}
        render={({ field: { value, onChange, ...rest } }) => (
          <Form.Item className="md:w-32">
            <Form.Label>
              {t("quotes.enquiryForm.extraPrice", "Price ({{currency}})", {
                currency: quoteCurrency.toUpperCase(),
              })}
            </Form.Label>
            <Form.Control>
              <Input
                type="number"
                min={0}
                placeholder="500"
                value={value ?? ""}
                onChange={(e) => onChange(toNumberOr(e.target.value, null))}
                {...rest}
              />
            </Form.Control>
          </Form.Item>
        )}
      />
      <Form.Field
        control={form.control}
        name={`extras.${index}.per`}
        render={({ field: { value, onChange, ref, ...rest } }) => (
          <Form.Item className="md:w-44">
            <Form.Label>{t("quotes.enquiryForm.extraPerLabel", "Charged")}</Form.Label>
            <Form.Control>
              <Select {...rest} value={value} onValueChange={onChange}>
                <Select.Trigger ref={ref}>
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="piece">
                    {t("quotes.enquiryForm.extraPerPiece", "a piece")}
                  </Select.Item>
                  <Select.Item value="order">
                    {t("quotes.enquiryForm.extraPerOrder", "for the whole order")}
                  </Select.Item>
                  <Select.Item value="each">
                    {t("quotes.enquiryForm.extraPerEach", "each … (name it)")}
                  </Select.Item>
                </Select.Content>
              </Select>
            </Form.Control>
          </Form.Item>
        )}
      />
      {per === "each" ? (
        <Form.Field
          control={form.control}
          name={`extras.${index}.each_label`}
          render={({ field }) => (
            <Form.Item className="md:w-32">
              <Form.Label>{t("quotes.enquiryForm.extraEachLabel", "Each what?")}</Form.Label>
              <Form.Control>
                <Input
                  {...field}
                  value={field.value ?? ""}
                  maxLength={40}
                  placeholder={String(t("quotes.enquiryForm.extraEachPlaceholder", "colour"))}
                />
              </Form.Control>
            </Form.Item>
          )}
        />
      ) : null}
      <Button type="button" variant="transparent" size="small" onClick={onRemove}>
        {t("actions.remove", "Remove")}
      </Button>
    </div>
  )
}

/** The pieces, notes and photos, one layer up, so the form stays short. */
const AskedDrawer = ({ enquiry }: { enquiry: PartnerEnquiry }) => {
  const { t } = useTranslation()
  const title = String(t("quotes.enquiryForm.whatTheyAsked", "See their pieces, notes and photos"))
  return (
    <StackedDrawer id="enquiry-pieces">
      <StackedDrawer.Trigger asChild>
        <Button type="button" variant="secondary" size="small" className="self-start">
          {title}
        </Button>
      </StackedDrawer.Trigger>
      <StackedDrawer.Content>
        <StackedDrawer.Header>
          <StackedDrawer.Title>{t("enquiries.pieces.title", "What they want")}</StackedDrawer.Title>
          <StackedDrawer.Description className="sr-only">{title}</StackedDrawer.Description>
        </StackedDrawer.Header>
        <StackedDrawer.Body className="overflow-y-auto p-0">
          <EnquiryPieces enquiry={enquiry} />
        </StackedDrawer.Body>
      </StackedDrawer.Content>
    </StackedDrawer>
  )
}

const Section = ({
  number,
  title,
  aside,
  action,
  children,
}: {
  number: number
  title: ReactNode
  aside?: ReactNode
  action?: ReactNode
  children: ReactNode
}) => (
  <Container className="flex flex-col gap-y-4 p-4 md:p-5">
    <div className="flex items-center justify-between gap-x-3">
      <div className="flex items-center gap-x-3">
        <span className="bg-ui-fg-base text-ui-bg-base flex size-6 shrink-0 items-center justify-center rounded-full text-xs">
          {number}
        </span>
        <Heading level="h2">{title}</Heading>
        {aside ? (
          <Text size="xsmall" className="text-ui-fg-subtle">
            {aside}
          </Text>
        ) : null}
      </div>
      {action}
    </div>
    {children}
  </Container>
)

const Fact = ({
  label,
  value,
  hint,
}: {
  label: ReactNode
  value: ReactNode
  hint?: ReactNode
}) => (
  <div className="bg-ui-bg-subtle flex flex-col gap-y-1 rounded-lg p-3">
    <Text size="xsmall" className="text-ui-fg-subtle">
      {label}
    </Text>
    <Text size="small" weight="plus" className="break-words">
      {value}
    </Text>
    {hint ? (
      <Text size="xsmall" className="text-ui-fg-subtle">
        {hint}
      </Text>
    ) : null}
  </div>
)

const LineRow = ({
  form,
  index,
  products,
  storeCurrency,
  rateOnFile,
  onRemove,
}: {
  form: FormApi
  index: number
  products: StoreProduct[]
  storeCurrency: string
  rateOnFile: (variantId: string) => number | null
  onRemove?: () => void
}) => {
  const { t } = useTranslation()
  const productId = useWatch({ control: form.control, name: `lines.${index}.product_id` })
  const variantId = useWatch({ control: form.control, name: `lines.${index}.variant_id` })
  const product = products.find((p) => p.id === productId)
  const variants = product?.variants ?? []
  const rate = variantId ? rateOnFile(variantId) : null

  return (
    <div className="flex items-start gap-x-3">
      <div className="mt-6 size-14 shrink-0 overflow-hidden rounded-md border border-ui-border-base bg-ui-bg-component">
        {product?.thumbnail ? (
          <img
            src={product.thumbnail}
            alt={product.title ?? ""}
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
        ) : null}
      </div>
    <div className="flex min-w-0 flex-1 flex-col gap-y-2">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="col-span-2 flex flex-col gap-y-2 md:col-span-1">
          <Form.Field
            control={form.control}
            name={`lines.${index}.product_id`}
            render={({ field: { value, ref } }) => (
              <Form.Item>
                <Form.Label>
                  {t("quotes.enquiryForm.product", "Product (from your store)")}
                </Form.Label>
                <Form.Control>
                  <Combobox
                    ref={ref}
                    value={value || ""}
                    placeholder={t("quotes.enquiryForm.searchProduct", "Search your products")}
                    options={products.map((p) => ({
                      value: p.id,
                      label: p.title ?? p.id,
                      thumbnail: p.thumbnail ?? null,
                    }))}
                    onChange={(next) => {
                      const id = typeof next === "string" ? next : ""
                      form.setValue(`lines.${index}.product_id`, id)
                      const picked = products.find((p) => p.id === id)
                      const only = picked?.variants?.length === 1
                      form.setValue(
                        `lines.${index}.variant_id`,
                        only ? picked!.variants![0].id : ""
                      )
                      form.setValue(`lines.${index}.override`, null)
                      form.setValue(`lines.${index}.unit_weight_grams`, null)
                    }}
                  />
                </Form.Control>
              </Form.Item>
            )}
          />
          {variants.length > 1 ? (
            <Form.Field
              control={form.control}
              name={`lines.${index}.variant_id`}
              render={({ field: { value, onChange, ref } }) => (
                <Form.Item>
                  <Form.Label>{t("quotes.enquiryForm.variant", "Variant")}</Form.Label>
                  <Form.Control>
                    <Select
                      value={value || undefined}
                      onValueChange={(next) => {
                        onChange(next)
                        form.setValue(`lines.${index}.unit_weight_grams`, null)
                      }}
                    >
                      <Select.Trigger ref={ref}>
                        <Select.Value
                          placeholder={t("quotes.enquiryForm.pickVariant", "Pick a variant")}
                        />
                      </Select.Trigger>
                      <Select.Content>
                        {variants.map((v) => (
                          <Select.Item key={v.id} value={v.id}>
                            {v.title ?? v.id}
                          </Select.Item>
                        ))}
                      </Select.Content>
                    </Select>
                  </Form.Control>
                </Form.Item>
              )}
            />
          ) : null}
        </div>
        <Form.Field
          control={form.control}
          name={`lines.${index}.quantity`}
          render={({ field: { value, onChange, ...rest } }) => (
            <Form.Item>
              <Form.Label>{t("fields.quantity", "Quantity")}</Form.Label>
              <Form.Control>
                <Input
                  type="number"
                  min={1}
                  step="1"
                  value={value ?? ""}
                  onChange={(e) => onChange(toNumberOr(e.target.value, null))}
                  {...rest}
                />
              </Form.Control>
              <Form.ErrorMessage />
            </Form.Item>
          )}
        />
        <Form.Field
          control={form.control}
          name={`lines.${index}.override`}
          render={({ field: { value, onChange, ...rest } }) => (
            <Form.Item>
              <Form.Label>
                {t("quotes.enquiryForm.pricePiece", "Price a piece ({{currency}})", {
                  currency: storeCurrency.toUpperCase(),
                })}
              </Form.Label>
              <Form.Control>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder={rate !== null ? String(rate) : undefined}
                  value={value ?? ""}
                  onChange={(e) => onChange(toNumberOr(e.target.value, null))}
                  {...rest}
                />
              </Form.Control>
              <Form.ErrorMessage />
            </Form.Item>
          )}
        />
        <div className="flex items-end">
          {onRemove ? (
            <Button type="button" variant="transparent" size="small" onClick={onRemove}>
              {t("actions.remove", "Remove")}
            </Button>
          ) : null}
        </div>
      </div>
      {variantId ? (
        <Text size="xsmall" className="text-ui-fg-subtle">
          {rate !== null
            ? t(
                "quotes.enquiryForm.rateOnFile",
                "{{price}} is your rate on file. Change it here for this quote only.",
                { price: money(rate, storeCurrency) }
              )
            : (
                <span className="text-ui-tag-orange-text">
                  {t(
                    "quotes.enquiryForm.noRateOnFile",
                    "No price on file for this piece in {{currency}}. Type your price a piece.",
                    { currency: storeCurrency.toUpperCase() }
                  )}
                </span>
              )}
        </Text>
      ) : null}
    </div>
    </div>
  )
}

/**
 * Import costs — only on an export. The fields and the DDP rule are the
 * wizard's (`quote-buyer-form.tsx`, #1447): the promise travels with its rates
 * and their basis, or not at all.
 */
const ImportCosts = ({ form }: { form: FormApi }) => {
  const { t } = useTranslation()
  const prepaid = useWatch({ control: form.control, name: "duties_prepaid" })

  const rateField = (
    name: "duty_rate_percent" | "import_tax_rate_percent" | "ddp_fee_total",
    label: ReactNode,
    optional: boolean,
    hint: ReactNode
  ) => (
    <Form.Field
      control={form.control}
      name={name}
      render={({ field: { onChange, value, ...rest } }) => (
        <Form.Item>
          <Form.Label optional={optional}>{label}</Form.Label>
          <Form.Control>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={value ?? ""}
              onChange={(e) => onChange(toNumberOr(e.target.value, null))}
              {...rest}
            />
          </Form.Control>
          <Form.Hint>{hint}</Form.Hint>
          <Form.ErrorMessage />
        </Form.Item>
      )}
    />
  )

  return (
    <div className="border-ui-border-base flex flex-col gap-y-3 border-t pt-4">
      <Text size="small" weight="plus">
        {t("quotes.enquiryForm.importCosts", "Crossing a border: import costs")}
      </Text>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Form.Field
          control={form.control}
          name="buyer_tax_id"
          render={({ field }) => (
            <Form.Item>
              <Form.Label optional>
                {t("quotes.enquiryForm.buyerVat", "Buyer's VAT / tax number")}
              </Form.Label>
              <Form.Control>
                <Input {...field} value={field.value ?? ""} placeholder="DE123456789" />
              </Form.Control>
              <Form.Hint>
                {t(
                  "quotes.create.buyer.taxIdHint",
                  "As the buyer gave it. Shown on the quote; it does not change the price or the tax."
                )}
              </Form.Hint>
            </Form.Item>
          )}
        />
        <Form.Field
          control={form.control}
          name="buyer_tax_id_type"
          render={({ field }) => (
            <Form.Item>
              <Form.Label optional>{t("fields.buyerTaxIdType", "Scheme")}</Form.Label>
              <Form.Control>
                <Input {...field} value={field.value ?? ""} placeholder="eu_vat" />
              </Form.Control>
            </Form.Item>
          )}
        />
      </div>
      <Form.Field
        control={form.control}
        name="duties_prepaid"
        render={({ field: { value, onChange, ...rest } }) => (
          <Form.Item>
            <div className="border-ui-border-base flex items-start justify-between gap-4 rounded-lg border p-3">
              <div className="flex flex-col gap-y-1">
                <Form.Label>
                  {t("quotes.enquiryForm.ddp", "We pay the import duty (DDP)")}
                </Form.Label>
                <Form.Hint>
                  {t(
                    "quotes.fields.dutiesPrepaidHint",
                    "Leave off and the buyer is the importer of record — duty and import VAT are theirs, and the quote says so."
                  )}
                </Form.Hint>
              </div>
              <Form.Control>
                <Switch
                  checked={Boolean(value)}
                  onCheckedChange={(checked) => {
                    onChange(checked)
                    if (!checked) {
                      // 🔴 Clear the rates when the promise is withdrawn: the
                      // backend refuses them on a non-DDP quote.
                      form.setValue("duty_rate_percent", null)
                      form.setValue("import_tax_rate_percent", null)
                      form.setValue("ddp_fee_total", null)
                      form.setValue("duty_basis", null)
                      form.clearErrors([
                        "duty_rate_percent",
                        "import_tax_rate_percent",
                        "ddp_fee_total",
                        "duty_basis",
                      ])
                    }
                  }}
                  {...rest}
                />
              </Form.Control>
            </div>
            <Form.ErrorMessage />
          </Form.Item>
        )}
      />
      {prepaid ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {rateField(
            "duty_rate_percent",
            t("quotes.fields.dutyRate", "Duty rate %"),
            false,
            t(
              "quotes.fields.dutyRateHint",
              "Applied to goods + freight. 0% is a real answer — AI-ECTA makes Indian textiles duty-free into Australia."
            )
          )}
          {rateField(
            "import_tax_rate_percent",
            t("quotes.fields.importTaxRate", "Import VAT / GST %"),
            false,
            t(
              "quotes.fields.importTaxRateHint",
              "Applied to goods + freight + duty — it is charged on a value that already includes the duty, and it is usually the largest of the three."
            )
          )}
          {rateField(
            "ddp_fee_total",
            t("quotes.fields.ddpFee", "Carrier clearance fee"),
            true,
            t(
              "quotes.fields.ddpFeeHint",
              "What the carrier charges for advancing the duty and tax (DHL calls it duty-tax-paid). In the quote's currency."
            )
          )}
          <div className="md:col-span-3">
            <Form.Field
              control={form.control}
              name="duty_basis"
              render={({ field }) => (
                <Form.Item>
                  <Form.Label>
                    {t("quotes.fields.dutyBasis", "How you got these rates")}
                  </Form.Label>
                  <Form.Control>
                    <Input {...field} value={field.value ?? ""} />
                  </Form.Control>
                  <Form.ErrorMessage />
                </Form.Item>
              )}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}

const TermsFields = ({
  form,
  producerName,
}: {
  form: FormApi
  producerName: string
}) => {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Form.Field
          control={form.control}
          name="deposit_pct"
          render={({ field: { onChange, value, ...rest } }) => (
            <Form.Item>
              <Form.Label optional>{t("quotes.fields.depositPct", "Deposit (%)")}</Form.Label>
              <Form.Control>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="30"
                  value={value ?? ""}
                  // 🔑 Only an EMPTY string is "unset" — 0 is a real term.
                  onChange={(e) => onChange(toNumberOr(e.target.value, undefined))}
                  {...rest}
                />
              </Form.Control>
              <Form.ErrorMessage />
            </Form.Item>
          )}
        />
        <Form.Field
          control={form.control}
          name="balance_trigger"
          render={({ field: { onChange, value, ref, ...rest } }) => (
            <Form.Item>
              <Form.Label optional>{t("quotes.fields.balanceTrigger", "Balance due")}</Form.Label>
              <Form.Control>
                <Select {...rest} value={value ?? "dispatch"} onValueChange={onChange}>
                  <Select.Trigger ref={ref}>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="dispatch">
                      {t("quotes.fields.balanceOnDispatch", "When the goods ship")}
                    </Select.Item>
                    <Select.Item value="sample_approved">
                      {t("quotes.fields.balanceOnSample", "When the buyer approves a sample")}
                    </Select.Item>
                    <Select.Item value="manual">
                      {t("quotes.fields.balanceManual", "Only when I ask for it")}
                    </Select.Item>
                  </Select.Content>
                </Select>
              </Form.Control>
            </Form.Item>
          )}
        />
        <Form.Field
          control={form.control}
          name="ttl_days"
          render={({ field: { onChange, value, ...rest } }) => (
            <Form.Item>
              <Form.Label optional>{t("quotes.fields.ttlDays", "Valid for (days)")}</Form.Label>
              <Form.Control>
                <Input
                  type="number"
                  min={1}
                  max={365}
                  placeholder="14"
                  value={value ?? ""}
                  onChange={(e) => onChange(toNumberOr(e.target.value, undefined))}
                  {...rest}
                />
              </Form.Control>
              <Form.ErrorMessage />
            </Form.Item>
          )}
        />
      </div>
      <Form.Field
        control={form.control}
        name="partner_note"
        render={({ field }) => (
          <Form.Item>
            <Form.Label optional>
              {t("quotes.enquiryForm.noteTo", "Note to {{producer}}", {
                producer: producerName,
              })}
            </Form.Label>
            <Form.Control>
              <Textarea
                {...field}
                value={field.value ?? ""}
                placeholder={String(
                  t("quotes.enquiryForm.notePlaceholder", "Anything they should know")
                )}
              />
            </Form.Control>
            <Form.ErrorMessage />
          </Form.Item>
        )}
      />
    </div>
  )
}
