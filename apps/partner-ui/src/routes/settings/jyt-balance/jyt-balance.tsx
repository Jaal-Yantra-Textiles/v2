import { Badge, Button, Container, Heading, Input, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

import { Skeleton } from "../../../components/common/skeleton"
import { SingleColumnPage } from "../../../components/layout/pages"
import { type JytBalance, useJytBalance, useTopUpJytBalance } from "../../../hooks/api/jyt-balance"

const rupees = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(n)

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-"

/** PURE: the amount typed, or why it cannot be paid. */
export const readTopUpAmount = (
  text: string,
  limits: { min: number; max: number }
): { amount: number } | { error: "empty" | "min" | "max" } => {
  const n = Math.round(Number(text) * 100) / 100
  if (!text.trim() || !Number.isFinite(n) || n <= 0) return { error: "empty" }
  if (n < limits.min) return { error: "min" }
  if (n > limits.max) return { error: "max" }
  return { amount: n }
}

/**
 * #3062 — Settings → JYT balance. What the partner has paid in ahead, what is
 * set aside for parcels on the way, what is waiting for money, and "Add money".
 */
export const SettingsJytBalance = () => {
  const { t } = useTranslation()
  const { data, isPending, isError, error } = useJytBalance()
  const [searchParams, setSearchParams] = useSearchParams()

  // Back from PayU. The server has already asked PayU whether the money came.
  useEffect(() => {
    const payment = searchParams.get("payment")
    if (!payment) return
    if (payment === "success") toast.success(t("partner.jytBalance.toast.added"))
    else if (payment === "pending") toast.info(t("partner.jytBalance.toast.pending"))
    else toast.error(t("partner.jytBalance.toast.failed"))
    setSearchParams({}, { replace: true })
  }, [searchParams, setSearchParams, t])

  if (isError) throw error

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet={false}>
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading>{t("partner.jytBalance.heading")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.jytBalance.subHeading")}
          </Text>
        </div>
        {isPending || !data ? (
          <div className="px-6 py-4">
            <Skeleton className="h-16 w-full" />
          </div>
        ) : (
          <Position data={data} />
        )}
      </Container>
      {data && <Waiting data={data} />}
      {data && <AddMoney data={data} />}
      {data && <Movements data={data} />}
    </SingleColumnPage>
  )
}

const Figure = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div className="flex flex-col gap-y-1 px-6 py-4">
    <Text size="small" className="text-ui-fg-subtle">{label}</Text>
    <Heading level="h2">{value}</Heading>
    {hint && <Text size="xsmall" className="text-ui-fg-muted">{hint}</Text>}
  </div>
)

const Position = ({ data }: { data: JytBalance }) => {
  const { t } = useTranslation()
  const { balance, included_parcels: inc } = data
  return (
    <div className="grid grid-cols-1 divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      <Figure
        label={t("partner.jytBalance.available")}
        value={rupees(balance.available)}
        hint={
          balance.credit_limit > 0
            ? t("partner.jytBalance.creditHint", { amount: rupees(balance.credit_limit) })
            : undefined
        }
      />
      <Figure
        label={t("partner.jytBalance.held")}
        value={rupees(balance.held)}
        hint={t("partner.jytBalance.heldHint")}
      />
      <Figure
        label={t("partner.jytBalance.included")}
        value={t("partner.jytBalance.includedValue", { used: inc.used, total: inc.per_month })}
        hint={t("partner.jytBalance.includedHint", { kg: inc.max_kg })}
      />
    </div>
  )
}

const Waiting = ({ data }: { data: JytBalance }) => {
  const { t } = useTranslation()
  if (!data.waiting.length) return null
  const total = Math.round(data.waiting.reduce((s, w) => s + w.needs, 0) * 100) / 100
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-y-1 px-6 py-4">
        <div className="flex items-center gap-x-2">
          <Heading level="h2">{t("partner.jytBalance.waiting.heading")}</Heading>
          <Badge color="orange" size="2xsmall">{data.waiting.length}</Badge>
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.jytBalance.waiting.body", { amount: rupees(total) })}
        </Text>
      </div>
      {data.waiting.map((w) => (
        <div key={w.reference_id} className="flex items-center justify-between gap-x-4 px-6 py-3">
          <Text size="small">{t("partner.jytBalance.waiting.order", { ref: w.display_ref || w.reference_id })}</Text>
          <Text size="small" className="text-ui-fg-subtle">{rupees(w.needs)}</Text>
        </div>
      ))}
    </Container>
  )
}

const AddMoney = ({ data }: { data: JytBalance }) => {
  const { t } = useTranslation()
  const [text, setText] = useState("")
  const topUp = useTopUpJytBalance()
  const { min, max } = data.topup

  const pay = () => {
    const read = readTopUpAmount(text, data.topup)
    if ("error" in read) {
      return toast.error(
        read.error === "empty"
          ? t("partner.jytBalance.add.errorEmpty")
          : read.error === "min"
            ? t("partner.jytBalance.add.errorMin", { amount: rupees(min) })
            : t("partner.jytBalance.add.errorMax", { amount: rupees(max) })
      )
    }
    topUp.mutate(read.amount, { onError: (e: any) => toast.error(e?.message || t("partner.jytBalance.toast.failed")) })
  }

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">{t("partner.jytBalance.add.heading")}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.jytBalance.add.body", { min: rupees(min), max: rupees(max) })}
        </Text>
      </div>
      <div className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center">
        <Input
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          placeholder={t("partner.jytBalance.add.placeholder")}
          aria-label={t("partner.jytBalance.add.placeholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="sm:max-w-[220px]"
        />
        <Button size="small" className="w-full sm:w-auto" isLoading={topUp.isPending} onClick={pay}>
          {t("partner.jytBalance.add.button")}
        </Button>
      </div>
    </Container>
  )
}

const Movements = ({ data }: { data: JytBalance }) => {
  const { t } = useTranslation()
  const label = (kind: string) =>
    kind === "deposit"
      ? t("partner.jytBalance.movements.deposit")
      : kind === "charge"
        ? t("partner.jytBalance.movements.charge")
        : kind === "refund"
          ? t("partner.jytBalance.movements.refund")
          : t("partner.jytBalance.movements.adjustment")
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">{t("partner.jytBalance.movements.heading")}</Heading>
      </div>
      {data.entries.length === 0 ? (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">{t("partner.jytBalance.movements.empty")}</Text>
        </div>
      ) : (
        data.entries.map((e) => (
          <div key={e.id} className="flex items-start justify-between gap-x-4 px-6 py-3">
            <div className="flex min-w-0 flex-col">
              <Text size="small" weight="plus">{label(e.kind)}</Text>
              <Text size="small" className="text-ui-fg-subtle">
                {[day(e.created_at), e.reason].filter(Boolean).join(" · ")}
              </Text>
            </div>
            <Text size="small" weight="plus" className={e.amount < 0 ? "" : "text-ui-tag-green-text"}>
              {e.amount < 0 ? `− ${rupees(-e.amount)}` : `+ ${rupees(e.amount)}`}
            </Text>
          </div>
        ))
      )}
    </Container>
  )
}
