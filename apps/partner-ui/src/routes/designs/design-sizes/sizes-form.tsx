import { Plus, Trash } from "@medusajs/icons"
import { Alert, Button, Container, DropdownMenu, Heading, IconButton, Input, Label, Text, toast } from "@medusajs/ui"
import type { TFunction } from "i18next"
import { type ComponentPropsWithoutRef, forwardRef, useId, useRef, useState } from "react"
import { useFieldArray, useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import { KeyboundForm } from "../../../components/utilities/keybound-form"
import { type PartnerDesign, useUpdatePartnerDesign } from "../../../hooks/api/partner-designs"
import { useDesignEstimateRequests } from "../../../hooks/api/partner-estimate-requests"
import { usePartnerProductionRuns } from "../../../hooks/api/partner-production-runs"
import { sdk } from "../../../lib/client"
import {
  QUICK_LETTERS,
  QUICK_NUMBERS,
  SUGGESTED,
  type SizeProblem,
  type SizesForm as Values,
  changesOld,
  fingerprint,
  hasMeasurement,
  problems,
  toForm,
  toSizeSets,
} from "../../../lib/design-size-form"

export const SizesForm = ({ design }: { design: PartnerDesign }) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useUpdatePartnerDesign(design.id)
  const { estimate_requests } = useDesignEstimateRequests(design.id)
  const { production_runs = [] } = usePartnerProductionRuns({ design_id: design.id, limit: 1 })
  const note = t("partner.designs.sizesForm.note")

  // What the form was opened with: the design may be read again behind it.
  const opened = (d: PartnerDesign) => ({
    form: toForm(d, note),
    print: fingerprint(d),
    // A job keeps a copy of the sizes only when they were stored one by one; from
    // the older map it has none, and its size sheet reads the design as it is now.
    older: !(d as { size_sets?: unknown[] }).size_sets?.length,
  })
  const [start, setStart] = useState(() => opened(design))
  const [newer, setNewer] = useState<PartnerDesign | null>(null)
  const [checking, setChecking] = useState(false)
  const [tried, setTried] = useState(false)
  const form = useForm<Values>({ defaultValues: start.form })
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "sizes" })
  // Read as it is at this render. `useWatch` runs one render behind the rows, so for a
  // moment after a removal "Remove L" stood on the row of XL.
  const now = form.watch()
  const wrong = problems(now, start.form)
  // Old text is said at once; an empty name only when saving was tried.
  const problemAt = (size: number, value?: number) =>
    wrong.find((p) => p.size === size && p.value === value && (tried || p.what !== "nameEmpty"))
  const sent = production_runs.length > 0 || estimate_requests.some((r) => !r.cancelled_at)

  const blank = () => form.getValues("measurements").map(() => "")
  const addSizes = (names: string[]) => append(names.map((name) => ({ was: null, name, values: blank() })))
  const addMeasurement = (name: string) => {
    form.setValue("measurements", [...form.getValues("measurements"), name], { shouldDirty: true })
    form.getValues("sizes").forEach((s, i) => form.setValue(`sizes.${i}.values`, [...s.values, ""], { shouldDirty: true }))
  }
  const copy = (from: number, to: number) =>
    form.setValue(`sizes.${to}.values`, [...form.getValues(`sizes.${from}.values`)], { shouldDirty: true })

  const submit = form.handleSubmit(async (values) => {
    setTried(true)
    if (problems(values, start.form).length) {
      toast.error(t("partner.designs.sizesForm.error.check"))
      return
    }
    // The save replaces the whole list, so look first whether it is still the one that was opened.
    setChecking(true)
    const latest = await sdk.client
      .fetch<{ design: PartnerDesign }>(`/partners/designs/${design.id}`, { method: "GET" })
      .then((r) => r.design)
      .catch(() => null)
    setChecking(false)
    if (!latest) {
      toast.error(t("partner.designs.sizesForm.readFailed"))
      return
    }
    if (fingerprint(latest) !== start.print) {
      setNewer(latest)
      return
    }
    await mutateAsync(
      { size_sets: toSizeSets(values) },
      {
        onSuccess: () => {
          toast.success(t("partner.designs.sizesForm.saved"))
          handleSuccess()
        },
        onError: (e) => toast.error(e.message),
      }
    ).catch(() => undefined)
  })

  const load = () => {
    if (!newer) return
    const fresh = opened(newer)
    setStart(fresh)
    form.reset(fresh.form)
    setNewer(null)
    setTried(false)
  }

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <RouteFocusModal.Body className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto">
          <div className="flex w-full max-w-[880px] flex-col gap-y-6 px-4 py-8 sm:px-6">
            <div>
              <Heading>{t("partner.designs.sizesForm.heading")}</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                {t("partner.designs.sizesForm.text")}
              </Text>
            </div>

            {newer ? (
              <Alert variant="warning" role="alert">
                <div className="flex flex-col items-start gap-y-2">
                  <Text size="small" weight="plus">
                    {t("partner.designs.sizesForm.changed.title")}
                  </Text>
                  <Text size="small">{t("partner.designs.sizesForm.changed.text")}</Text>
                  <Button size="small" variant="secondary" type="button" onClick={load}>
                    {t("partner.designs.sizesForm.changed.load")}
                  </Button>
                </div>
              </Alert>
            ) : null}

            {fields.length ? null : (
              <div className="flex flex-wrap items-center gap-2" data-testid="quick-sizes">
                <Text size="small" className="text-ui-fg-subtle w-full">
                  {t("partner.designs.sizesForm.none")}
                </Text>
                <Button size="small" variant="secondary" type="button" onClick={() => addSizes(QUICK_LETTERS)}>
                  {t("partner.designs.sizesForm.quickLetters")}
                </Button>
                <Button size="small" variant="secondary" type="button" onClick={() => addSizes(QUICK_NUMBERS)}>
                  {t("partner.designs.sizesForm.quickNumbers")}
                </Button>
              </div>
            )}

            <div className="flex flex-col gap-y-3">
              {fields.map((field, i) => {
                const name = now.sizes?.[i]?.name?.trim() || t("partner.designs.sizesForm.size", { n: i + 1 })
                const others = (now.sizes ?? []).flatMap((s, j) => (j !== i && s.values.some((v) => v.trim()) ? [j] : []))
                return (
                  <Container key={field.id} className="flex flex-col gap-y-4 p-4" role="group" aria-label={name}>
                    <div className="flex items-end gap-x-2">
                      <Field
                        className="min-w-0 max-w-[220px] flex-1"
                        label={t("partner.designs.sizesForm.name")}
                        problem={problemAt(i)}
                        {...form.register(`sizes.${i}.name`)}
                      />
                      <div className="ml-auto flex shrink-0 items-center gap-x-1 self-start pt-6">
                        {others.length ? (
                          <DropdownMenu>
                            <DropdownMenu.Trigger asChild>
                              <Button
                                size="small"
                                variant="transparent"
                                type="button"
                                aria-label={t("partner.designs.sizesForm.copyFrom")}
                              >
                                {t("partner.designs.sizesForm.copy")}
                              </Button>
                            </DropdownMenu.Trigger>
                            <DropdownMenu.Content align="end">
                              {others.map((j) => (
                                <DropdownMenu.Item key={j} onClick={() => copy(j, i)}>
                                  {now.sizes[j].name || t("partner.designs.sizesForm.size", { n: j + 1 })}
                                </DropdownMenu.Item>
                              ))}
                            </DropdownMenu.Content>
                          </DropdownMenu>
                        ) : null}
                        <IconButton
                          size="small"
                          variant="transparent"
                          type="button"
                          aria-label={t("partner.designs.sizesForm.remove", { name })}
                          onClick={() => remove(i)}
                        >
                          <Trash />
                        </IconButton>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 items-start gap-3 sm:grid-cols-4 md:grid-cols-6">
                      {(now.measurements ?? []).map((m, c) => (
                        <Field
                          key={m}
                          label={label(m, t)}
                          inputMode="decimal"
                          problem={problemAt(i, c)}
                          {...form.register(`sizes.${i}.values.${c}`)}
                        />
                      ))}
                    </div>
                  </Container>
                )
              })}
              <Button
                size="small"
                variant="secondary"
                type="button"
                className="self-start"
                onClick={() => append({ was: null, name: "", values: blank() })}
              >
                <Plus />
                {t("partner.designs.sizesForm.addSize")}
              </Button>
            </div>

            {fields.length ? <AddMeasurement have={now.measurements ?? []} onAdd={addMeasurement} /> : null}
          </div>
        </RouteFocusModal.Body>
        <RouteFocusModal.Footer>
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {sent && changesOld(now, start.form) ? (
              <Text size="small" className="text-ui-fg-subtle mr-auto" role="status">
                {t(start.older ? "partner.designs.sizesForm.sentWorkOlder" : "partner.designs.sizesForm.sentWork")}
              </Text>
            ) : null}
            <RouteFocusModal.Close asChild>
              <Button size="small" variant="secondary" type="button">
                {t("actions.cancel")}
              </Button>
            </RouteFocusModal.Close>
            <Button size="small" type="submit" isLoading={checking || isPending} disabled={!!newer}>
              {t("partner.designs.sizesForm.save")}
            </Button>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}

type T = TFunction

/** A measurement the form knows, in words; any other name exactly as it was given. */
const label = (m: string, t: T): string => {
  const known = SUGGESTED.find((s) => s === m)
  return known ? t(`partner.designs.sizesForm.suggest.${known}`) : m
}

const wrongText = (problem: SizeProblem, t: T): string => {
  switch (problem.what) {
    case "nameEmpty":
      return t("partner.designs.sizesForm.error.nameEmpty")
    case "nameTwice":
      return t("partner.designs.sizesForm.error.nameTwice")
    case "oldText":
      return t("partner.designs.sizesForm.error.oldText", { text: problem.text ?? "" })
    default:
      return t("partner.designs.sizesForm.error.number")
  }
}

type FieldProps = {
  label: string
  problem?: SizeProblem
  className?: string
} & Omit<ComponentPropsWithoutRef<typeof Input>, "size">

const Field = forwardRef<HTMLInputElement, FieldProps>(({ label, problem, className, ...input }, ref) => {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className={className ?? "min-w-0"}>
      <Label size="xsmall" weight="plus" htmlFor={id} className="mb-1 block break-words">
        {label}
      </Label>
      <Input
        {...input}
        ref={ref}
        id={id}
        size="small"
        autoComplete="off"
        aria-invalid={!!problem}
        aria-describedby={problem ? `${id}-problem` : undefined}
      />
      {problem ? (
        <Text id={`${id}-problem`} size="xsmall" className="text-ui-fg-error mt-1 break-words">
          {wrongText(problem, t)}
        </Text>
      ) : null}
    </div>
  )
})
Field.displayName = "SizeField"

/** The usual measurements in one press, or a name of their own. */
const AddMeasurement = ({ have, onAdd }: { have: string[]; onAdd: (name: string) => void }) => {
  const { t } = useTranslation()
  const [own, setOwn] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const twice = !!own.trim() && hasMeasurement(have, own)
  const add = () => {
    const name = own.trim()
    if (!name || twice) return
    onAdd(name)
    setOwn("")
    input.current?.focus()
  }
  return (
    <div className="flex flex-col gap-y-2" role="group" aria-label={t("partner.designs.sizesForm.addMeasurement")}>
      <Text size="small" weight="plus">
        {t("partner.designs.sizesForm.addMeasurement")}
      </Text>
      <div className="flex flex-wrap items-center gap-2">
        {SUGGESTED.filter((s) => !hasMeasurement(have, s)).map((s) => (
          <Button key={s} size="small" variant="secondary" type="button" onClick={() => onAdd(s)}>
            {label(s, t)}
          </Button>
        ))}
        <div className="flex min-w-0 flex-[1_1_240px] items-center gap-x-2">
          <div className="min-w-0 max-w-[260px] flex-1">
            <Input
              ref={input}
              size="small"
              value={own}
              maxLength={60}
              aria-label={t("partner.designs.sizesForm.addMeasurement")}
              placeholder={t("partner.designs.sizesForm.ownName")}
              onChange={(e) => setOwn(e.target.value)}
              onKeyDown={(e) => {
                // Enter adds the measurement; it does not save the form.
                if (e.key === "Enter") {
                  e.preventDefault()
                  add()
                }
              }}
            />
          </div>
          <Button size="small" variant="secondary" type="button" disabled={!own.trim() || twice} onClick={add}>
            {t("partner.designs.sizesForm.addNamed")}
          </Button>
        </div>
      </div>
      {twice ? (
        <Text size="xsmall" className="text-ui-fg-error" role="alert">
          {t("partner.designs.sizesForm.error.measurementTwice")}
        </Text>
      ) : null}
    </div>
  )
}
