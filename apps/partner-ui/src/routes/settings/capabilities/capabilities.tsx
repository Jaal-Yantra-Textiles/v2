import {
  Badge,
  Button,
  Container,
  Heading,
  Switch,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { useMemo } from "react"
import { useNavigate } from "react-router-dom"

import { SingleColumnPage } from "../../../components/layout/pages"
import { GeneralSectionSkeleton } from "../../../components/common/skeleton"
import {
  CapabilityRate,
  useDeleteCapabilityRate,
  useDeleteCapabilitySample,
  usePartnerCapabilityRates,
  usePartnerWorkSettings,
  useUpdatePartnerWorkSettings,
} from "../../../hooks/api/partner-capability-rates"
import {
  CapabilitySample,
  usePartnerCapabilities,
} from "../../../hooks/api/partner-inquiries"
import { InquiriesSection } from "./inquiries-section"

/**
 * Settings › Capabilities & Rates (#2753 S2a).
 *
 * The maker's own rate card is what feeds producers' estimates: a producer
 * looking for someone to make their design sees these numbers, and an
 * estimate request is pre-filled from them. What the partner saves here is
 * live at once, labelled as their own rate (founder 2026-12-04).
 */

const errMsg = (e: any) => e?.message || "Something went wrong"
const money = (v: number | string | null | undefined, ccy: string) =>
  v == null || v === "" ? null : `${ccy.toUpperCase()} ${Number(v).toLocaleString()}`

// ---------------------------------------------------------------- opt-in ----

const WorkSettingsSection = () => {
  const { settings, isPending, isError } = usePartnerWorkSettings()
  const { mutateAsync, isPending: saving } = useUpdatePartnerWorkSettings()

  if (isPending) return <GeneralSectionSkeleton rowCount={2} />
  if (isError || !settings) {
    return (
      <Container className="px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">Could not load this setting.</Text>
      </Container>
    )
  }

  const set = async (next: boolean | null) => {
    try {
      const { settings: s } = await mutateAsync({ accepts_partner_work: next })
      toast.success(s.effective ? "Producers can find you and ask for estimates" : "Producers can no longer find you")
    } catch (e) {
      toast.error("Could not save", { description: errMsg(e) })
    }
  }

  const automatic = settings.accepts_partner_work === null

  return (
    <Container className="divide-y p-0">
      <div className="flex items-start justify-between gap-x-6 px-6 py-4">
        <div className="flex flex-col gap-y-1">
          <Heading level="h2">Take work from other partners</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            When this is on, partners who produce their own designs can find you, see your rates
            below, and send you a design for an estimate. You always choose whether to take a job.
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            {automatic
              ? settings.effective
                ? "Automatic: on, because you have rates on your card."
                : "Automatic: switches on once you add your first rate."
              : settings.effective
                ? "On."
                : "Off — producers cannot find you."}
          </Text>
          {!automatic && (
            <Button size="small" variant="transparent" className="w-fit px-0" disabled={saving} onClick={() => set(null)}>
              Back to automatic
            </Button>
          )}
        </div>
        <Switch
          checked={settings.effective}
          disabled={saving}
          onCheckedChange={(v) => set(v)}
          aria-label="Take work from other partners"
        />
      </div>
      <div className="flex items-start justify-between gap-x-6 px-6 py-4">
        <div className="flex flex-col gap-y-1">
          <Heading level="h2">Show me to sellers for drop-ship</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Sellers on JYT can find you, see the town you ship from, what you make and how many
            parcels you have shipped, and sell your products with you shipping straight to their
            buyers. Your street address and stock levels are never shown.
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            {settings.dropship_listed
              ? "On."
              : "Off — sellers cannot find you. Products you already ship keep working."}
          </Text>
        </div>
        <Switch
          checked={settings.dropship_listed}
          disabled={saving}
          onCheckedChange={async (v) => {
            try {
              await mutateAsync({ dropship_listed: v })
              toast.success(v ? "Sellers can find you for drop-ship" : "Sellers can no longer find you for drop-ship")
            } catch (e) {
              toast.error("Could not save", { description: errMsg(e) })
            }
          }}
          aria-label="Show me to sellers for drop-ship"
        />
      </div>
    </Container>
  )
}

// ------------------------------------------------------------- rate card ----
// Add / edit open in a right drawer (rate-drawer.tsx, #2925).

const RateCardSection = () => {
  const { rates, techniques, isPending, isError } = usePartnerCapabilityRates()
  const del = useDeleteCapabilityRate()
  const prompt = usePrompt()
  const navigate = useNavigate()
  const label = useMemo(() => Object.fromEntries(techniques.map((t) => [t.slug, t.label])), [techniques])

  if (isPending) return <GeneralSectionSkeleton rowCount={3} />
  if (isError) {
    return <Container className="px-6 py-4"><Text size="small">Could not load your rates.</Text></Container>
  }

  const remove = async (r: CapabilityRate) => {
    const ok = await prompt({
      title: "Remove this rate?",
      description: `Producers will stop seeing your ${label[r.technique] ?? r.technique} rate.`,
      confirmText: "Remove",
      cancelText: "Keep",
    })
    if (!ok) return
    try {
      await del.mutateAsync(r.id)
      toast.success("Rate removed")
    } catch (e) {
      toast.error("Could not remove", { description: errMsg(e) })
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h2">Your rates</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            What you charge per technique. A range is fine — producers see it as your own estimate.
          </Text>
        </div>
        <Button size="small" variant="secondary" onClick={() => navigate("rates/create")}>Add rate</Button>
      </div>

      {rates.length === 0 && (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            No rates yet. Add what you charge for the work you do — without a rate, producers see "ask" instead of a price.
          </Text>
        </div>
      )}

      {rates.map((r) => (
        <div key={r.id} className="flex items-start justify-between gap-x-4 px-6 py-3">
          <div className="flex flex-col gap-y-0.5">
            <div className="flex items-center gap-x-2">
              <Text size="small" weight="plus">{label[r.technique] ?? r.technique}</Text>
              {r.source !== "partner_quoted" && (
                <Badge size="2xsmall" color="orange">
                  {r.source === "admin_estimate" ? "Our estimate — please check" : "From past work"}
                </Badge>
              )}
            </div>
            <Text size="small">
              {money(r.price_low, r.currency_code)}
              {r.price_high != null && Number(r.price_high) !== Number(r.price_low) ? ` – ${money(r.price_high, r.currency_code)}` : ""}
              {` per ${r.unit.replace(/_/g, " ")}`}
              {r.setup_fee != null && Number(r.setup_fee) > 0 ? ` · setup ${money(r.setup_fee, r.currency_code)}` : ""}
            </Text>
            <Text size="xsmall" className="text-ui-fg-subtle">
              {[
                r.min_qty || r.max_qty ? `${r.min_qty ?? 1}–${r.max_qty ?? "any"} pieces` : "any quantity",
                r.lead_days != null ? `${r.lead_days} days to make` : null,
                `updated ${new Date(r.observed_at).toLocaleDateString()}`,
              ].filter(Boolean).join(" · ")}
            </Text>
          </div>
          <div className="flex gap-x-2">
            <Button size="small" variant="transparent" onClick={() => navigate(`rates/${r.id}/edit`)}>Edit</Button>
            <Button size="small" variant="transparent" onClick={() => remove(r)}>Remove</Button>
          </div>
        </div>
      ))}
    </Container>
  )
}

// --------------------------------------------------------------- samples ----
// Add / edit open in a right drawer (sample-drawer.tsx, #2925).

const SampleRow = ({ s }: { s: CapabilitySample }) => {
  const del = useDeleteCapabilitySample()
  const prompt = usePrompt()
  const navigate = useNavigate()

  const remove = async () => {
    const ok = await prompt({ title: "Remove this sample?", description: s.title, confirmText: "Remove", cancelText: "Keep" })
    if (!ok) return
    try {
      await del.mutateAsync(s.id)
      toast.success("Sample removed")
    } catch (e) {
      toast.error("Could not remove", { description: errMsg(e) })
    }
  }

  return (
    <div className="flex items-start justify-between gap-x-4 px-6 py-3">
      <div className="flex gap-x-3">
        {(s.media ?? []).slice(0, 3).map((m) => (
          <img key={m.id} src={m.url} alt="" className="h-12 w-12 rounded object-cover" />
        ))}
        <div className="flex flex-col">
          <Text size="small" weight="plus">{s.title}</Text>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {[s.technique, s.material].filter(Boolean).join(" · ") || "No technique noted"}
          </Text>
        </div>
      </div>
      <div className="flex gap-x-2">
        <Button size="small" variant="transparent" onClick={() => navigate(`samples/${s.id}/edit`)}>Edit</Button>
        <Button size="small" variant="transparent" onClick={remove}>Remove</Button>
      </div>
    </div>
  )
}

const SamplesSection = () => {
  const { samples, isPending, isError } = usePartnerCapabilities({ limit: 100 })
  const navigate = useNavigate()

  if (isPending) return <GeneralSectionSkeleton rowCount={3} />
  if (isError) {
    return <Container className="px-6 py-4"><Text size="small">Could not load your samples.</Text></Container>
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h2">Samples of your work</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Photos of things you have made. Producers see them as proof beside your rates.
          </Text>
        </div>
        <Button size="small" variant="secondary" onClick={() => navigate("samples/create")}>Add sample</Button>
      </div>
      {samples.length === 0 && (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">No samples yet.</Text>
        </div>
      )}
      {samples.map((s) => <SampleRow key={s.id} s={s} />)}
    </Container>
  )
}

export const SettingsCapabilities = () => (
  <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet>
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading>Capabilities &amp; Rates</Heading>
        <Text className="text-ui-fg-subtle" size="small">
          What you make, what you charge, and whether other partners can send you work
        </Text>
      </div>
    </Container>
    {/* #2944 — "What can you make?" merged in here: the asks about what you
        make sit with your rates and samples. Each ask opens over this page. */}
    <InquiriesSection />
    <WorkSettingsSection />
    <RateCardSection />
    <SamplesSection />
  </SingleColumnPage>
)

export const Component = SettingsCapabilities
