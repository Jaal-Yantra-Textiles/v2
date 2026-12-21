import { HttpTypes } from "@medusajs/types"
import { Button, Heading, ProgressStatus, ProgressTabs, Text, toast } from "@medusajs/ui"
import { useEffect, useMemo, useRef, useState } from "react"
import { useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import {
  RouteFocusModal,
  useRouteModal,
} from "../../../../../components/modals"
import { KeyboundForm } from "../../../../../components/utilities/keybound-form"
import { useExtendableForm } from "../../../../../dashboard-app/forms/hooks"
import {
  useCreateProduct,
  useOptionPalettes,
  useUpsertProductSpecFor,
  useWeaveCatalog,
  type ProductSpecPayload,
} from "../../../../../hooks/api/products"
import { ProductSpecForm } from "../../../../../components/forms/product-spec-form"
import { usePartnerUpload } from "../../../../../hooks/api/uploads"
import { prepareForUpload } from "../../../../../lib/compress-image"
import { extractErrorMessage } from "../../../../../lib/extract-error-message"
import {
  listFormProblems,
  problemLine,
  type FormProblem,
} from "../../../../../lib/product-create-problems"
import {
  createSingleFlight,
  runCreateSubmit,
  uploadOneByOne,
  type SubmitStage,
} from "../../../../../lib/product-create-submit"
import { useExtension } from "../../../../../providers/extension-provider"
import {
  PRODUCT_CREATE_FORM_DEFAULTS,
  ProductCreateSchema,
} from "../../constants"
import { normalizeProductFormValues } from "../../utils"
import { ProductCreateDetailsForm } from "../product-create-details-form"
import { ProductCreateInventoryKitForm } from "../product-create-inventory-kit-form"
import type { HowItSellsStep } from "../../../../../lib/how-it-will-sell"
import { ProductCreateHowItSells } from "../product-create-how-it-sells"
import { ProductCreateOptionsForm } from "../product-create-options-form"
import { ProductCreateOrganizeForm } from "../product-create-organize-form"
import { ProductCreateVariantsForm } from "../product-create-variants-form"
import { useDocumentDirection } from "../../../../../hooks/use-document-direction"

enum Tab {
  DETAILS = "details",
  ORGANIZE = "organize",
  OPTIONS = "options",
  VARIANTS = "variants",
  INVENTORY = "inventory",
  SPEC = "spec",
  HOW_IT_SELLS = "how-it-sells",
}

/** Steps the "How it will sell" warnings link back to. */
const WARNING_STEP_TAB: Record<HowItSellsStep, Tab> = {
  details: Tab.DETAILS,
  organize: Tab.ORGANIZE,
  options: Tab.OPTIONS,
  variants: Tab.VARIANTS,
  inventory: Tab.INVENTORY,
}

/** Step order, to tell a step back from a step forward. */
const TAB_ORDER: Tab[] = [
  Tab.DETAILS,
  Tab.ORGANIZE,
  Tab.OPTIONS,
  Tab.VARIANTS,
  Tab.INVENTORY,
  Tab.SPEC,
  Tab.HOW_IT_SELLS,
]

type TabState = Record<Tab, ProgressStatus>

/** Photos sent so far, for the footer line while they upload. */
type UploadProgress = { done: number; total: number }

const SAVE_DRAFT_BUTTON = "save-draft-button"

const EMPTY_SPEC: ProductSpecPayload = {
  weave_technique: null,
  weave_label: null,
  params: null,
  finishes: [],
  notes: null,
  colors: [],
  fields: [],
}

type ProductCreateFormProps = {
  defaultChannel?: HttpTypes.AdminSalesChannel
  regions: HttpTypes.AdminRegion[]
  store: HttpTypes.AdminStore
  pricePreferences: HttpTypes.AdminPricePreference[]
}

export const ProductCreateForm = ({
  defaultChannel,
  regions,
  store,
  pricePreferences,
}: ProductCreateFormProps) => {
  const [tab, setTab] = useState<Tab>(Tab.DETAILS)
  const [tabState, setTabState] = useState<TabState>({
    [Tab.DETAILS]: "in-progress",
    [Tab.ORGANIZE]: "not-started",
    [Tab.OPTIONS]: "not-started",
    [Tab.VARIANTS]: "not-started",
    [Tab.INVENTORY]: "not-started",
    [Tab.SPEC]: "not-started",
    [Tab.HOW_IT_SELLS]: "not-started",
  })

  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { getFormConfigs } = useExtension()
  const configs = getFormConfigs("product", "create")
  const direction = useDocumentDirection()
  const form = useExtendableForm({
    defaultValues: {
      ...PRODUCT_CREATE_FORM_DEFAULTS,
      sales_channels: defaultChannel
        ? [{ id: defaultChannel.id, name: defaultChannel.name }]
        : [],
    },
    schema: ProductCreateSchema,
    configs,
  })

  const { mutateAsync, isPending } = useCreateProduct()
  // Shared options (Colour, Size…): an option whose title matches one is
  // LINKED on save, not re-created as a private copy without swatches.
  const { palettes } = useOptionPalettes()
  const { mutateAsync: uploadFiles } = usePartnerUpload()

  // #1342: the production spec is authored here but SAVED AFTER the product
  // exists — it lives on a linked module keyed by product id, which the wizard
  // does not have until the create call returns. Held outside the form schema
  // because it is not part of the product payload at all.
  const { mutateAsync: saveSpec } = useUpsertProductSpecFor()
  const { families, techniques } = useWeaveCatalog()
  const [spec, setSpec] = useState<ProductSpecPayload>(EMPTY_SPEC)
  const specHasContent =
    !!spec.weave_technique ||
    !!spec.weave_label?.trim() ||
    !!spec.notes?.trim() ||
    !!spec.finishes?.length ||
    !!spec.colors?.some((c) => c.name.trim()) ||
    !!spec.fields?.some((f) => (f.label ?? f.key).trim())

  const regionsCurrencyMap = useMemo(() => {
    if (!regions?.length) {
      return {}
    }

    return regions.reduce(
      (acc, reg) => {
        acc[reg.id] = reg.currency_code
        return acc
      },
      {} as Record<string, string>
    )
  }, [regions])

  /**
   * TODO: Important to revisit this - use variants watch so high in the tree can cause needless rerenders of the entire page
   * which is suboptimal when rerenders are caused by bulk editor changes
   */

  const watchedVariants = useWatch({
    control: form.control,
    name: "variants",
  })

  const showInventoryTab = useMemo(
    () => watchedVariants.some((v) => v.manage_inventory && v.inventory_kit),
    [watchedVariants]
  )

  // What is stopping Continue / Publish, named by field and step. Shown in
  // the footer: a step only draws the errors of its own fields, so without
  // this an invalid field on another step was a dead button with no message.
  const [problems, setProblems] = useState<FormProblem[]>([])
  // The save stage now running. The photo upload comes BEFORE the create
  // call, so `isPending` alone left Publish idle, enabled and silent for the
  // whole upload: minutes for a phone photo on a slow line, and every further
  // press started another full upload beside it.
  const [stage, setStage] = useState<SubmitStage | null>(null)
  const [progress, setProgress] = useState<UploadProgress | null>(null)
  const singleFlight = useRef(createSingleFlight()).current
  const isSaving = isPending || stage !== null

  const stepTab = (step: HowItSellsStep) =>
    step === "inventory" && !showInventoryTab
      ? Tab.VARIANTS
      : WARNING_STEP_TAB[step]

  /** Shows what failed the form check. Returns true when nothing did. */
  const reportProblems = (errors: unknown) => {
    const found = listFormProblems(errors)
    setProblems(found)
    if (!found.length) {
      return true
    }
    const first = found[0]
    console.warn("[product-create] the form is not valid", found)
    // Take the partner to the step that holds the field.
    setTab(stepTab(first.step))
    toast.error(
      t("products.create.problems.toast", {
        step: t(`products.create.howItSells.steps.${first.step}`),
      }),
      { description: problemLine(first) }
    )
    return false
  }

  /** Invalid, yet no field error to name: say so instead of doing nothing. */
  const reportUnknownProblem = () => {
    console.warn("[product-create] invalid form with no field error")
    toast.error(t("products.create.problems.unknown"))
  }

  /** The full form check behind Continue and the step tabs. */
  const checkForm = async () => {
    const valid = await form.trigger()
    if (valid) {
      setProblems([])
      return true
    }
    if (reportProblems(form.formState.errors)) {
      reportUnknownProblem()
    }
    return false
  }

  const handleSubmit = form.handleSubmit(
    async (values, e) => {
      let isDraftSubmission = false
      if (e?.nativeEvent instanceof SubmitEvent) {
        const submitter = e?.nativeEvent?.submitter as HTMLButtonElement | null
        isDraftSubmission = submitter?.dataset?.name === SAVE_DRAFT_BUTTON
      }

      setProblems([])
      const media = values.media || []
      const payload = { ...values, media: undefined }

      // One save at a time: a second press while this one runs does nothing.
      await singleFlight(() =>
        runCreateSubmit({
          upload: media.length
            ? () =>
                // One photo per request, the thumbnail first: each request is
                // small once the photo is shrunk, and the footer can count.
                uploadOneByOne(
                  [...media].sort(
                    (a, b) => Number(b.isThumbnail) - Number(a.isThumbnail)
                  ),
                  async (m) => {
                    const file = await prepareForUpload(m.file)
                    const r = await uploadFiles([file])
                    return r.files.map((f) => ({
                      ...f,
                      isThumbnail: m.isThumbnail,
                    }))
                  },
                  (done, total) => setProgress({ done, total })
                )
            : undefined,
          build: (
            uploadedMedia: (HttpTypes.AdminFile & { isThumbnail: boolean })[]
          ) =>
            normalizeProductFormValues({
              ...payload,
              // Uploaded files: only `url` and `isThumbnail` are read from here on.
              media: uploadedMedia.map((f) => ({
                id: f.id,
                url: f.url,
                isThumbnail: f.isThumbnail,
                file: null,
              })),
              status: (isDraftSubmission ? "draft" : "published") as any,
              regionsCurrencyMap,
              sharedOptions: palettes ?? [],
            }),
          create: (body) => mutateAsync(body),
          finish: async (data) => {
            toast.success(
              t("products.create.successToast", {
                title: data.product.title,
              })
            )

            // The product is already created at this point, so a failing spec
            // save must not read as a failed create. Report it and continue to
            // the product, where the spec panel can be filled in again — losing
            // the typed spec is bad, but stranding the partner on a wizard whose
            // product HAS been created would be worse.
            if (specHasContent) {
              try {
                await saveSpec({
                  product_id: data.product.id,
                  payload: {
                    ...spec,
                    colors: (spec.colors ?? []).filter((c) => c.name.trim()),
                    fields: (spec.fields ?? []).filter((f) =>
                      (f.label ?? f.key).trim()
                    ),
                  },
                })
              } catch (error) {
                toast.error(
                  extractErrorMessage(
                    error,
                    "The product was created, but its spec could not be saved. Add it from the product page."
                  )
                )
              }
            }

            handleSuccess(`../${data.product.id}`)
          },
          onStage: (next) => {
            setStage(next)
            if (next !== "upload") {
              setProgress(null)
            }
          },
          // Every failure is said out loud and logged. Nothing is created
          // without its photos: a failed upload stops the save.
          onError: (failedAt, error) => {
            console.error(`[product-create] save failed at "${failedAt}"`, error)
            toast.error(
              extractErrorMessage(
                error,
                failedAt === "upload"
                  ? t("products.media.failedToUpload")
                  : t(`products.create.problems.failed.${failedAt}`)
              )
            )
          },
        })
      )
    },
    // The form check failed on save: name the field and the step.
    (errors) => {
      if (reportProblems(errors)) {
        reportUnknownProblem()
      }
    }
  )

  const onNext = async (currentTab: Tab) => {
    if (!(await checkForm())) {
      return
    }

    if (currentTab === Tab.DETAILS) {
      setTab(Tab.ORGANIZE)
    }

    if (currentTab === Tab.ORGANIZE) {
      setTab(Tab.OPTIONS)
    }

    if (currentTab === Tab.OPTIONS) {
      setTab(Tab.VARIANTS)
    }

    if (currentTab === Tab.VARIANTS) {
      setTab(showInventoryTab ? Tab.INVENTORY : Tab.SPEC)
    }

    if (currentTab === Tab.INVENTORY) {
      setTab(Tab.SPEC)
    }

    if (currentTab === Tab.SPEC) {
      setTab(Tab.HOW_IT_SELLS)
    }
  }

  useEffect(() => {
    const currentState = { ...tabState }
    if (tab === Tab.DETAILS) {
      currentState[Tab.DETAILS] = "in-progress"
    }
    if (tab === Tab.ORGANIZE) {
      currentState[Tab.DETAILS] = "completed"
      currentState[Tab.ORGANIZE] = "in-progress"
    }
    if (tab === Tab.OPTIONS) {
      currentState[Tab.DETAILS] = "completed"
      currentState[Tab.ORGANIZE] = "completed"
      currentState[Tab.OPTIONS] = "in-progress"
    }
    if (tab === Tab.VARIANTS) {
      currentState[Tab.DETAILS] = "completed"
      currentState[Tab.ORGANIZE] = "completed"
      currentState[Tab.OPTIONS] = "completed"
      currentState[Tab.VARIANTS] = "in-progress"
    }
    if (tab === Tab.INVENTORY) {
      currentState[Tab.DETAILS] = "completed"
      currentState[Tab.ORGANIZE] = "completed"
      currentState[Tab.OPTIONS] = "completed"
      currentState[Tab.VARIANTS] = "completed"
      currentState[Tab.INVENTORY] = "in-progress"
    }
    if (tab === Tab.SPEC) {
      currentState[Tab.DETAILS] = "completed"
      currentState[Tab.ORGANIZE] = "completed"
      currentState[Tab.OPTIONS] = "completed"
      currentState[Tab.VARIANTS] = "completed"
      if (showInventoryTab) {
        currentState[Tab.INVENTORY] = "completed"
      }
      currentState[Tab.SPEC] = "in-progress"
    }
    if (tab === Tab.HOW_IT_SELLS) {
      currentState[Tab.DETAILS] = "completed"
      currentState[Tab.ORGANIZE] = "completed"
      currentState[Tab.OPTIONS] = "completed"
      currentState[Tab.VARIANTS] = "completed"
      if (showInventoryTab) {
        currentState[Tab.INVENTORY] = "completed"
      }
      currentState[Tab.SPEC] = "completed"
      currentState[Tab.HOW_IT_SELLS] = "in-progress"
    }

    setTabState({ ...currentState })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- we only want this effect to run when the tab changes
  }, [tab])

  return (
    <RouteFocusModal.Form form={form}>
      <KeyboundForm
        onKeyDown={(e) => {
          // We want to continue to the next tab on enter instead of saving as draft immediately
          if (e.key === "Enter") {
            if (
              e.target instanceof HTMLTextAreaElement &&
              !(e.metaKey || e.ctrlKey)
            ) {
              return
            }

            e.preventDefault()

            if (e.metaKey || e.ctrlKey) {
              // ⌘/Ctrl+Enter advances until the LAST tab, where it submits.
              // "How it will sell" is now that tab (#2992); keyed off an earlier
              // tab it would publish before the partner has seen the summary.
              if (tab !== Tab.HOW_IT_SELLS) {
                e.preventDefault()
                e.stopPropagation()
                onNext(tab)

                return
              }

              handleSubmit()
            }
          }
        }}
        onSubmit={handleSubmit}
        className="flex h-full flex-col"
      >
        <ProgressTabs
          dir={direction}
          value={tab}
          onValueChange={async (next) => {
            // Going BACK is always allowed: the field to fix may be on an
            // earlier step, and a blocked tab was a second dead button.
            const goingBack =
              TAB_ORDER.indexOf(next as Tab) < TAB_ORDER.indexOf(tab)

            if (!goingBack && !(await checkForm())) {
              return
            }

            setTab(next as Tab)
          }}
          className="flex h-full flex-col overflow-hidden"
        >
          <RouteFocusModal.Header>
            <div className="-my-2 w-full border-l">
              <ProgressTabs.List className="justify-start-start flex w-full items-center">
                <ProgressTabs.Trigger
                  status={tabState[Tab.DETAILS]}
                  value={Tab.DETAILS}
                  className="max-w-[200px] truncate"
                >
                  {t("products.create.tabs.details")}
                </ProgressTabs.Trigger>
                <ProgressTabs.Trigger
                  status={tabState[Tab.ORGANIZE]}
                  value={Tab.ORGANIZE}
                  className="max-w-[200px] truncate"
                >
                  {t("products.create.tabs.organize")}
                </ProgressTabs.Trigger>
                <ProgressTabs.Trigger
                  status={tabState[Tab.OPTIONS]}
                  value={Tab.OPTIONS}
                  className="max-w-[200px] truncate"
                >
                  {t("products.create.tabs.options")}
                </ProgressTabs.Trigger>
                <ProgressTabs.Trigger
                  status={tabState[Tab.VARIANTS]}
                  value={Tab.VARIANTS}
                  className="max-w-[200px] truncate"
                >
                  {t("products.create.tabs.variants")}
                </ProgressTabs.Trigger>
                {showInventoryTab && (
                  <ProgressTabs.Trigger
                    status={tabState[Tab.INVENTORY]}
                    value={Tab.INVENTORY}
                    className="max-w-[200px] truncate"
                  >
                    {t("products.create.tabs.inventory")}
                  </ProgressTabs.Trigger>
                )}
                <ProgressTabs.Trigger
                  status={tabState[Tab.SPEC]}
                  value={Tab.SPEC}
                  className="max-w-[200px] truncate"
                >
                  Spec
                </ProgressTabs.Trigger>
                <ProgressTabs.Trigger
                  status={tabState[Tab.HOW_IT_SELLS]}
                  value={Tab.HOW_IT_SELLS}
                  className="max-w-[200px] truncate"
                >
                  {t("products.create.tabs.howItSells")}
                </ProgressTabs.Trigger>
              </ProgressTabs.List>
            </div>
          </RouteFocusModal.Header>
          <RouteFocusModal.Body className="size-full overflow-hidden">
            <ProgressTabs.Content
              className="size-full overflow-y-auto"
              value={Tab.DETAILS}
            >
              <ProductCreateDetailsForm form={form} />
            </ProgressTabs.Content>
            <ProgressTabs.Content
              className="size-full overflow-y-auto"
              value={Tab.ORGANIZE}
            >
              <ProductCreateOrganizeForm form={form} />
            </ProgressTabs.Content>
            <ProgressTabs.Content
              className="size-full overflow-y-auto"
              value={Tab.OPTIONS}
            >
              <ProductCreateOptionsForm form={form} />
            </ProgressTabs.Content>
            <ProgressTabs.Content
              className="size-full overflow-y-auto"
              value={Tab.VARIANTS}
            >
              <ProductCreateVariantsForm
                form={form}
                store={store}
                regions={regions}
                pricePreferences={pricePreferences}
              />
            </ProgressTabs.Content>
            {showInventoryTab && (
              <ProgressTabs.Content
                className="size-full overflow-y-auto"
                value={Tab.INVENTORY}
              >
                <ProductCreateInventoryKitForm form={form} />
              </ProgressTabs.Content>
            )}
            <ProgressTabs.Content
              className="size-full overflow-y-auto"
              value={Tab.SPEC}
            >
              <div className="mx-auto flex w-full max-w-[720px] flex-col gap-y-6 px-6 py-8">
                <div>
                  <Heading level="h1">Production spec</Heading>
                  <Text size="small" className="text-ui-fg-subtle">
                    Optional. The weave, colours and specs you'd make this to —
                    worth writing down before you take a custom order. You can
                    add or change all of it later.
                  </Text>
                </div>
                <ProductSpecForm
                  value={spec}
                  onChange={setSpec}
                  techniques={techniques}
                  families={families}
                  /* A product that does not exist yet cannot be accepting
                     orders — that switch belongs on the product page. */
                  showCustomOrderSection={false}
                />
              </div>
            </ProgressTabs.Content>
            <ProgressTabs.Content
              className="size-full overflow-y-auto"
              value={Tab.HOW_IT_SELLS}
            >
              <ProductCreateHowItSells
                form={form}
                store={store}
                onGoTo={(step) => setTab(stepTab(step))}
              />
            </ProgressTabs.Content>
          </RouteFocusModal.Body>
        </ProgressTabs>
        <RouteFocusModal.Footer>
          <div className="flex w-full items-center justify-between gap-x-4">
            <SaveStatus
              problems={problems}
              stage={stage}
              progress={progress}
              onGoTo={(step) => setTab(stepTab(step))}
            />
            <div className="flex shrink-0 items-center justify-end gap-x-2">
              <RouteFocusModal.Close asChild>
                <Button variant="secondary" size="small">
                  {t("actions.cancel")}
                </Button>
              </RouteFocusModal.Close>
              <Button
                data-name={SAVE_DRAFT_BUTTON}
                size="small"
                type="submit"
                isLoading={isSaving}
                disabled={isSaving}
                className="whitespace-nowrap"
              >
                {t("actions.saveAsDraft")}
              </Button>
              <PrimaryButton tab={tab} next={onNext} isLoading={isSaving} />
            </div>
          </div>
        </RouteFocusModal.Footer>
      </KeyboundForm>
    </RouteFocusModal.Form>
  )
}

/**
 * Footer, left side: why Continue / Publish did nothing (field + step, with a
 * button to that step), or that the photos are uploading. Never empty while
 * something is wrong or running.
 */
const SaveStatus = ({
  problems,
  stage,
  progress,
  onGoTo,
}: {
  problems: FormProblem[]
  stage: SubmitStage | null
  progress: UploadProgress | null
  onGoTo: (step: HowItSellsStep) => void
}) => {
  const { t } = useTranslation()

  if (stage) {
    return (
      <Text
        size="small"
        className="text-ui-fg-subtle"
        role="status"
        data-testid="product-create-save-status"
      >
        {stage === "upload"
          ? t("products.create.problems.uploading", {
              current: Math.min((progress?.done ?? 0) + 1, progress?.total ?? 1),
              total: progress?.total ?? 1,
            })
          : t("products.create.problems.saving")}
      </Text>
    )
  }

  const first = problems[0]
  if (!first) {
    return <span />
  }

  const step = t(`products.create.howItSells.steps.${first.step}`)

  return (
    <div
      className="flex min-w-0 items-center gap-x-3"
      role="alert"
      data-testid="product-create-problems"
    >
      <Text size="small" className="text-ui-fg-error min-w-0 truncate">
        {t("products.create.problems.inline", { step })} {problemLine(first)}
        {problems.length > 1
          ? ` ${t("products.create.problems.more", {
              count: problems.length - 1,
            })}`
          : ""}
      </Text>
      <Button
        size="small"
        variant="secondary"
        type="button"
        className="shrink-0"
        onClick={() => onGoTo(first.step)}
      >
        {t("products.create.howItSells.fixIt", { step })}
      </Button>
    </div>
  )
}

type PrimaryButtonProps = {
  tab: Tab
  next: (tab: Tab) => void
  isLoading?: boolean
}

const PrimaryButton = ({ tab, next, isLoading }: PrimaryButtonProps) => {
  const { t } = useTranslation()

  if (tab === Tab.HOW_IT_SELLS) {
    return (
      <Button
        data-name="publish-button"
        key="submit-button"
        type="submit"
        variant="primary"
        size="small"
        isLoading={isLoading}
        disabled={isLoading}
      >
        {t("actions.publish")}
      </Button>
    )
  }

  return (
    <Button
      key="next-button"
      type="button"
      variant="primary"
      size="small"
      disabled={isLoading}
      onClick={() => next(tab)}
    >
      {t("actions.continue")}
    </Button>
  )
}
