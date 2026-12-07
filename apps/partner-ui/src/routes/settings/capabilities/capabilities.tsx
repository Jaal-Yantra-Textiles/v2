import {
  Badge,
  Button,
  Container,
  Heading,
  Input,
  Label,
  Select,
  Switch,
  Text,
  Textarea,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { useMemo, useRef, useState } from "react"

import { SingleColumnPage } from "../../../components/layout/pages"
import { GeneralSectionSkeleton } from "../../../components/common/skeleton"
import {
  CapabilityRate,
  RateInput,
  useCreateCapabilityRate,
  useDeleteCapabilityRate,
  useDeleteCapabilitySample,
  usePartnerCapabilityRates,
  usePartnerWorkSettings,
  useUpdateCapabilityRate,
  useUpdateCapabilitySample,
  useUpdatePartnerWorkSettings,
} from "../../../hooks/api/partner-capability-rates"
import {
  CapabilitySample,
  useCreatePartnerCapability,
  usePartnerCapabilities,
  useUploadCapabilityMedia,
} from "../../../hooks/api/partner-inquiries"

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
const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v))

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

type RateDraft = Record<keyof Omit<RateInput, "technique" | "unit" | "tax_basis" | "currency_code" | "notes">, string> & {
  technique: string
  unit: string
  tax_basis: string
  notes: string
}

const emptyDraft: RateDraft = {
  technique: "",
  unit: "piece",
  price_low: "",
  price_high: "",
  setup_fee: "",
  lead_days: "",
  min_qty: "",
  max_qty: "",
  tax_basis: "unknown",
  notes: "",
}

const toDraft = (r: CapabilityRate): RateDraft => ({
  technique: r.technique,
  unit: r.unit,
  price_low: String(r.price_low ?? ""),
  price_high: r.price_high == null ? "" : String(r.price_high),
  setup_fee: r.setup_fee == null ? "" : String(r.setup_fee),
  lead_days: r.lead_days == null ? "" : String(r.lead_days),
  min_qty: r.min_qty == null ? "" : String(r.min_qty),
  max_qty: r.max_qty == null ? "" : String(r.max_qty),
  tax_basis: r.tax_basis,
  notes: r.notes ?? "",
})

const fromDraft = (d: RateDraft): RateInput => ({
  technique: d.technique,
  unit: d.unit,
  price_low: Number(d.price_low),
  price_high: numOrNull(d.price_high),
  setup_fee: numOrNull(d.setup_fee),
  lead_days: numOrNull(d.lead_days),
  min_qty: numOrNull(d.min_qty),
  max_qty: numOrNull(d.max_qty),
  tax_basis: d.tax_basis as RateInput["tax_basis"],
  notes: d.notes.trim() || null,
})

const RateForm = ({
  initial,
  techniques,
  units,
  saving,
  onSave,
  onCancel,
}: {
  initial: RateDraft
  techniques: { slug: string; label: string }[]
  units: string[]
  saving: boolean
  onSave: (d: RateDraft) => void
  onCancel: () => void
}) => {
  const [d, setD] = useState<RateDraft>(initial)
  const f = (k: keyof RateDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setD({ ...d, [k]: e.target.value })
  const valid = d.technique && d.price_low.trim() !== "" && !Number.isNaN(Number(d.price_low))

  const num = (k: keyof RateDraft, label: string, hint?: string) => (
    <div className="flex flex-col gap-y-1">
      <Label size="xsmall">{label}</Label>
      <Input size="small" type="number" min={0} value={d[k]} onChange={f(k)} placeholder={hint} />
    </div>
  )

  return (
    <div className="flex flex-col gap-y-3 px-6 py-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall">Technique</Label>
          <Select value={d.technique} onValueChange={(v) => setD({ ...d, technique: v })}>
            <Select.Trigger><Select.Value placeholder="Choose" /></Select.Trigger>
            <Select.Content>
              {techniques.map((t) => <Select.Item key={t.slug} value={t.slug}>{t.label}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall">Price is per</Label>
          <Select value={d.unit} onValueChange={(v) => setD({ ...d, unit: v })}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              {units.map((u) => <Select.Item key={u} value={u}>{u.replace(/_/g, " ")}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall">GST</Label>
          <Select value={d.tax_basis} onValueChange={(v) => setD({ ...d, tax_basis: v })}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="gst_exclusive">Price excludes GST</Select.Item>
              <Select.Item value="gst_inclusive">Price includes GST</Select.Item>
              <Select.Item value="unknown">Not sure</Select.Item>
            </Select.Content>
          </Select>
        </div>
        {num("price_low", "Price from (₹)")}
        {num("price_high", "Price up to (₹)", "Same as from")}
        {num("setup_fee", "One-off setup fee (₹)", "None")}
        {num("min_qty", "For orders from (pieces)", "Any")}
        {num("max_qty", "Up to (pieces)", "Any")}
        {num("lead_days", "Days to make")}
      </div>
      <div className="flex flex-col gap-y-1">
        <Label size="xsmall">Notes for producers</Label>
        <Textarea value={d.notes} onChange={f("notes")} rows={2} />
      </div>
      <div className="flex justify-end gap-x-2">
        <Button size="small" variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button size="small" onClick={() => onSave(d)} disabled={!valid || saving} isLoading={saving}>Save rate</Button>
      </div>
    </div>
  )
}

const RateCardSection = () => {
  const { rates, techniques, units, isPending, isError } = usePartnerCapabilityRates()
  const create = useCreateCapabilityRate()
  const update = useUpdateCapabilityRate()
  const del = useDeleteCapabilityRate()
  const prompt = usePrompt()
  const [editing, setEditing] = useState<string | "new" | null>(null)
  const label = useMemo(() => Object.fromEntries(techniques.map((t) => [t.slug, t.label])), [techniques])

  if (isPending) return <GeneralSectionSkeleton rowCount={3} />
  if (isError) {
    return <Container className="px-6 py-4"><Text size="small">Could not load your rates.</Text></Container>
  }

  const save = async (d: RateDraft, id?: string) => {
    try {
      if (id) await update.mutateAsync({ id, ...fromDraft(d) })
      else await create.mutateAsync(fromDraft(d))
      toast.success("Rate saved — producers see it now")
      setEditing(null)
    } catch (e) {
      toast.error("Could not save the rate", { description: errMsg(e) })
    }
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
        {editing !== "new" && (
          <Button size="small" variant="secondary" onClick={() => setEditing("new")}>Add rate</Button>
        )}
      </div>

      {editing === "new" && (
        <RateForm
          initial={emptyDraft}
          techniques={techniques}
          units={units}
          saving={create.isPending}
          onSave={(d) => save(d)}
          onCancel={() => setEditing(null)}
        />
      )}

      {rates.length === 0 && editing !== "new" && (
        <div className="px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            No rates yet. Add what you charge for the work you do — without a rate, producers see "ask" instead of a price.
          </Text>
        </div>
      )}

      {rates.map((r) =>
        editing === r.id ? (
          <RateForm
            key={r.id}
            initial={toDraft(r)}
            techniques={techniques}
            units={units}
            saving={update.isPending}
            onSave={(d) => save(d, r.id)}
            onCancel={() => setEditing(null)}
          />
        ) : (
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
              <Button size="small" variant="transparent" onClick={() => setEditing(r.id)}>Edit</Button>
              <Button size="small" variant="transparent" onClick={() => remove(r)}>Remove</Button>
            </div>
          </div>
        )
      )}
    </Container>
  )
}

// --------------------------------------------------------------- samples ----

const SampleRow = ({ s }: { s: CapabilitySample }) => {
  const update = useUpdateCapabilitySample()
  const del = useDeleteCapabilitySample()
  const prompt = usePrompt()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState({ title: s.title, technique: s.technique ?? "", material: s.material ?? "", notes: s.notes ?? "" })

  const save = async () => {
    try {
      await update.mutateAsync({
        id: s.id,
        title: draft.title,
        technique: draft.technique || null,
        material: draft.material || null,
        notes: draft.notes || null,
      })
      toast.success("Sample updated")
      setEditing(false)
    } catch (e) {
      toast.error("Could not save", { description: errMsg(e) })
    }
  }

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
    <div className="flex flex-col gap-y-2 px-6 py-3">
      <div className="flex items-start justify-between gap-x-4">
        <div className="flex gap-x-3">
          {(s.media ?? []).slice(0, 3).map((m) => (
            <img key={m.id} src={m.url} alt="" className="h-12 w-12 rounded object-cover" />
          ))}
          {!editing && (
            <div className="flex flex-col">
              <Text size="small" weight="plus">{s.title}</Text>
              <Text size="xsmall" className="text-ui-fg-subtle">
                {[s.technique, s.material].filter(Boolean).join(" · ") || "No technique noted"}
              </Text>
            </div>
          )}
        </div>
        {!editing && (
          <div className="flex gap-x-2">
            <Button size="small" variant="transparent" onClick={() => setEditing(true)}>Edit</Button>
            <Button size="small" variant="transparent" onClick={remove}>Remove</Button>
          </div>
        )}
      </div>
      {editing && (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          <Input size="small" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="What it is" />
          <Input size="small" value={draft.technique} onChange={(e) => setDraft({ ...draft, technique: e.target.value })} placeholder="Technique" />
          <Input size="small" value={draft.material} onChange={(e) => setDraft({ ...draft, material: e.target.value })} placeholder="Material" />
          <Textarea className="md:col-span-3" rows={2} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Notes" />
          <div className="flex justify-end gap-x-2 md:col-span-3">
            <Button size="small" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="small" onClick={save} disabled={!draft.title.trim()} isLoading={update.isPending}>Save</Button>
          </div>
        </div>
      )}
    </div>
  )
}

const SamplesSection = () => {
  const { samples, isPending, isError } = usePartnerCapabilities({ limit: 100 })
  const create = useCreatePartnerCapability()
  const upload = useUploadCapabilityMedia()
  const fileRef = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ title: "", technique: "", material: "" })
  const [files, setFiles] = useState<File[]>([])

  if (isPending) return <GeneralSectionSkeleton rowCount={3} />
  if (isError) {
    return <Container className="px-6 py-4"><Text size="small">Could not load your samples.</Text></Container>
  }

  const add = async () => {
    try {
      const media = files.length ? (await upload.mutateAsync(files)).media : []
      await create.mutateAsync({
        title: draft.title,
        technique: draft.technique || null,
        material: draft.material || null,
        media_file_ids: media.map((m) => m.id),
      })
      toast.success("Sample added")
      setAdding(false)
      setDraft({ title: "", technique: "", material: "" })
      setFiles([])
    } catch (e) {
      toast.error("Could not add the sample", { description: errMsg(e) })
    }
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
        {!adding && <Button size="small" variant="secondary" onClick={() => setAdding(true)}>Add sample</Button>}
      </div>

      {adding && (
        <div className="grid grid-cols-1 gap-2 px-6 py-4 md:grid-cols-3">
          <Input size="small" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="What it is, e.g. Kantha quilt, queen" />
          <Input size="small" value={draft.technique} onChange={(e) => setDraft({ ...draft, technique: e.target.value })} placeholder="Technique, e.g. kantha stitch" />
          <Input size="small" value={draft.material} onChange={(e) => setDraft({ ...draft, material: e.target.value })} placeholder="Material, e.g. cotton" />
          <div className="flex items-center gap-x-2 md:col-span-3">
            <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 10))} />
            <Button size="small" variant="secondary" onClick={() => fileRef.current?.click()}>Choose photos</Button>
            <Text size="xsmall" className="text-ui-fg-subtle">{files.length ? `${files.length} photo(s)` : "Up to 10 photos"}</Text>
          </div>
          <div className="flex justify-end gap-x-2 md:col-span-3">
            <Button size="small" variant="secondary" onClick={() => setAdding(false)}>Cancel</Button>
            <Button size="small" onClick={add} disabled={!draft.title.trim()} isLoading={create.isPending || upload.isPending}>Add</Button>
          </div>
        </div>
      )}

      {samples.length === 0 && !adding && (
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
    <WorkSettingsSection />
    <RateCardSection />
    <SamplesSection />
  </SingleColumnPage>
)

export const Component = SettingsCapabilities
