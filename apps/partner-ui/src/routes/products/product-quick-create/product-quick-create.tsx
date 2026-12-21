import { zodResolver } from "@hookform/resolvers/zod"
import { useMemo, useRef, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import {
  Alert,
  Button,
  Heading,
  Input,
  Label,
  Text,
  Textarea,
  toast,
} from "@medusajs/ui"
import { PencilSquare, Plus, Sparkles, XMarkMini } from "@medusajs/icons"
import { z } from "zod"

import { RouteFocusModal, useRouteModal } from "../../../components/modals"
import { KeyboundForm } from "../../../components/utilities/keybound-form"
import { Form } from "../../../components/common/form"
import { Skeleton } from "../../../components/common/skeleton"
import { useAiUsage, useDescribeImage } from "../../../hooks/api/ai"
import { useCreateQuickProduct } from "../../../hooks/api/products"
import { usePartnerStores } from "../../../hooks/api/partner-stores"
import { usePartnerUpload } from "../../../hooks/api/uploads"
import { castNumber } from "../../../lib/cast-number"
import { prepareForUpload } from "../../../lib/compress-image"
import { extractErrorMessage } from "../../../lib/extract-error-message"
import { uploadOneByOne } from "../../../lib/product-create-submit"

const QuickProductSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().optional(),
  price: z.string().min(1, "Price is required"),
  stock_quantity: z.string().optional(),
})

type QuickProductSchemaType = z.infer<typeof QuickProductSchema>

// RouteFocusModal mounts the RouteModalProvider INSIDE its JSX tree, so a
// component that renders `<RouteFocusModal>` cannot itself call
// `useRouteModal()` at the top of its own function body (the provider isn't
// in the ancestry yet and the hook throws). Wrap the route with a
// provider-free shell and put the form — which actually needs the hook —
// into a child that's rendered inside the modal.
export const ProductQuickCreate = () => {
  return (
    <RouteFocusModal>
      <RouteFocusModal.Title asChild>
        <span className="sr-only">Quick add product</span>
      </RouteFocusModal.Title>
      <RouteFocusModal.Description asChild>
        <span className="sr-only">
          Create a single-variant product with one price and one stock number.
        </span>
      </RouteFocusModal.Description>
      <ProductQuickCreateForm />
    </RouteFocusModal>
  )
}

const ProductQuickCreateForm = () => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { stores, isLoading: isStoresLoading } = usePartnerStores() as any
  const store = stores?.[0] as any

  const defaultCurrency =
    (store?.supported_currencies || []).find((c: any) => c.is_default)
      ?.currency_code ??
    store?.supported_currencies?.[0]?.currency_code ??
    ""

  const [images, setImages] = useState<string[]>([])
  const [upgradeBanner, setUpgradeBanner] = useState<
    | { used: number; limit: number; message: string }
    | null
  >(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const { mutateAsync: upload } = usePartnerUpload()
  // Photos upload when they are picked. Each is made smaller first and sent
  // on its own, so the line under the photos can count them.
  const [uploading, setUploading] = useState<{
    done: number
    total: number
  } | null>(null)
  const isUploading = uploading !== null
  const { mutateAsync: createProduct, isPending: isCreating } =
    useCreateQuickProduct()
  const { mutateAsync: describeImage, isPending: isDescribing } =
    useDescribeImage()
  const { image_describe: describeQuota } = useAiUsage()

  const form = useForm<QuickProductSchemaType>({
    defaultValues: {
      title: "",
      description: "",
      price: "",
      stock_quantity: "",
    },
    resolver: zodResolver(QuickProductSchema),
  })

  const onPickFiles = async (files: FileList | null) => {
    if (!files || !files.length || isUploading) return
    const picked = Array.from(files)
    setUploading({ done: 0, total: picked.length })
    try {
      await uploadOneByOne(
        picked,
        async (file) => {
          const res = await upload([await prepareForUpload(file)])
          const urls = (res.files || []).map((f: any) => f.url).filter(Boolean)
          // Each photo shows as soon as it is up; one that fails later does
          // not lose the ones before it.
          setImages((prev) => [...prev, ...urls])
          return urls
        },
        (done, total) => setUploading({ done, total })
      )
    } catch (e: any) {
      console.error("[product-quick-create] photo upload failed", e)
      toast.error(
        extractErrorMessage(e, "The photo could not be uploaded. Please try again.")
      )
    } finally {
      setUploading(null)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const onSubmit = form.handleSubmit(async (values) => {
    // A product saved while its photos are still going up would have none.
    if (isUploading) {
      toast.info("Photos are still uploading. Please wait a moment.")
      return
    }

    const price = castNumber(values.price)
    const stockRaw = (values.stock_quantity || "").trim()
    const stock_quantity = stockRaw === "" ? undefined : castNumber(stockRaw)

    if (isNaN(price)) {
      form.setError("price", { message: "Enter a valid number" })
      return
    }
    if (stock_quantity !== undefined && isNaN(stock_quantity)) {
      form.setError("stock_quantity", { message: "Enter a valid number" })
      return
    }

    await createProduct(
      {
        title: values.title.trim(),
        description: values.description?.trim() || undefined,
        thumbnail: images[0],
        images,
        price,
        stock_quantity,
      },
      {
        onSuccess: () => {
          toast.success("Product created")
          handleSuccess("/products")
        },
        onError: (err: any) => {
          console.error("[product-quick-create] create failed", err)
          toast.error(extractErrorMessage(err, "Could not create product"))
        },
      }
    ).catch(() => {
      // Already reported by onError above; do not leave an unhandled rejection.
    })
  },
  // A field that failed the check may be scrolled out of view: say which.
  (errors) => {
    const first = Object.values(errors)[0]
    toast.error(
      (first?.message as string) || "Please check the form and try again."
    )
  })

  const currencyLabel = useMemo(
    () => (defaultCurrency ? defaultCurrency.toUpperCase() : ""),
    [defaultCurrency]
  )

  // Wait until we know the default currency before rendering the form — the
  // price suffix renders off it and seeing the currency pop in after the
  // fact is jarring. Shell-level <ProgressBar/> covers the chunk-load
  // phase; this covers the data-resolve phase inside the modal.
  if (isStoresLoading) {
    return <ProductQuickCreateSkeleton />
  }

  return (
    <RouteFocusModal.Form form={form}>
        <KeyboundForm
          onSubmit={onSubmit}
          className="flex size-full flex-col overflow-hidden"
        >
          <RouteFocusModal.Header />
          <RouteFocusModal.Body className="flex flex-col overflow-y-auto">
            <div className="mx-auto w-full max-w-xl px-4 py-8 flex flex-col gap-y-6">
              <div className="text-center">
                <Heading level="h1">Quick add product</Heading>
                <Text size="small" className="text-ui-fg-subtle mt-1">
                  One photo, title, price, stock — done.
                </Text>
              </div>

              {upgradeBanner && (
                // @medusajs/ui Alert has no onDismiss — dismissal is internal
                // state. Use `key` so a new banner payload re-mounts the Alert
                // rather than reusing a previously-dismissed instance.
                <Alert
                  key={`${upgradeBanner.used}-${upgradeBanner.limit}-${upgradeBanner.message}`}
                  variant="warning"
                  dismissible
                >
                  <div className="flex flex-col gap-y-2">
                    <Text size="small" weight="plus">
                      {upgradeBanner.used}/{upgradeBanner.limit} free AI
                      descriptions used this month
                    </Text>
                    <Text size="small">
                      {upgradeBanner.message} Upgrade your plan to keep
                      generating descriptions.
                    </Text>
                    <div>
                      <Button
                        size="small"
                        variant="primary"
                        type="button"
                        onClick={() => {
                          handleSuccess("/settings/plan")
                        }}
                      >
                        See plans
                      </Button>
                    </div>
                  </div>
                </Alert>
              )}

              {/* Photos */}
              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">
                  Photos
                </Label>
                <div className="flex flex-wrap gap-2">
                  {images.map((url) => (
                    <div
                      key={url}
                      className="relative group h-[60px] w-[60px] rounded-md overflow-hidden border border-ui-border-base"
                      title={url}
                    >
                      <img
                        src={url}
                        alt=""
                        className="h-full w-full object-cover object-center"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setImages((prev) => prev.filter((u) => u !== url))
                        }
                        className="absolute -top-2 -right-2 invisible group-hover:visible bg-ui-bg-base border border-ui-border-base rounded-full p-0.5"
                        aria-label="Remove photo"
                      >
                        <XMarkMini />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className="flex h-[60px] w-[60px] items-center justify-center rounded-md border border-dashed border-ui-border-base hover:border-ui-border-interactive text-ui-fg-muted hover:text-ui-fg-subtle"
                    aria-label="Add photo"
                  >
                    <Plus />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    hidden
                    onChange={(e) => onPickFiles(e.target.files)}
                  />
                </div>
                {isUploading && (
                  <Text size="xsmall" className="text-ui-fg-muted">
                    Uploading photo{" "}
                    {Math.min((uploading?.done ?? 0) + 1, uploading?.total ?? 1)}{" "}
                    of {uploading?.total ?? 1}. Keep this page open.
                  </Text>
                )}
              </div>

              {/* Title */}
              <Form.Field
                control={form.control}
                name="title"
                render={({ field }) => (
                  <Form.Item>
                    <div className="flex items-center justify-between">
                      <Form.Label>Title</Form.Label>
                      {images.length > 0 && (
                        <div className="flex items-center gap-x-2">
                          {describeQuota && (
                            <Text
                              size="xsmall"
                              className="text-ui-fg-muted"
                              title="Free AI descriptions reset on the 1st of each month"
                            >
                              {describeQuota.used}/{describeQuota.limit} free
                            </Text>
                          )}
                          <Button
                            type="button"
                            variant="transparent"
                            size="small"
                            isLoading={isDescribing}
                            disabled={
                              isDescribing ||
                              (describeQuota && !describeQuota.allowed)
                            }
                            onClick={async () => {
                              const first = images[0]
                              if (!first) return
                              try {
                                const res = await describeImage({
                                  imageUrl: first,
                                  hint: form.getValues("title") || undefined,
                                })
                                if (!form.getValues("title")) {
                                  form.setValue("title", res.title, {
                                    shouldDirty: true,
                                  })
                                }
                                form.setValue(
                                  "description",
                                  res.description,
                                  { shouldDirty: true }
                                )
                                setUpgradeBanner(null)
                                toast.success("Description drafted from image")
                              } catch (err: any) {
                                // 402 → quota exhausted. The server already
                                // returned used/limit so we pin a sticky
                                // banner with a plans CTA; toast alone is
                                // too easy to miss.
                                if (
                                  err?.status === 402 &&
                                  err?.upgrade_required
                                ) {
                                  setUpgradeBanner({
                                    used: err.used,
                                    limit: err.limit,
                                    message:
                                      err.message ||
                                      "You've used your free AI descriptions for this month.",
                                  })
                                } else {
                                  toast.error(
                                    err?.message ||
                                      "Could not generate a description"
                                  )
                                }
                              }
                            }}
                          >
                            <Sparkles className="text-ui-fg-interactive" />
                            <span>Describe from image</span>
                          </Button>
                        </div>
                      )}
                    </div>
                    <Form.Control>
                      <Input {...field} placeholder="Handmade cotton dari" />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              {/* Description */}
              <Form.Field
                control={form.control}
                name="description"
                render={({ field }) => (
                  <Form.Item>
                    <Form.Label>Description (optional)</Form.Label>
                    <Form.Control>
                      <Textarea
                        {...field}
                        rows={4}
                        placeholder="A few sentences about the product."
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )}
              />

              {/* Price + Stock side by side */}
              <div className="grid grid-cols-2 gap-x-4">
                <Form.Field
                  control={form.control}
                  name="price"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>Price</Form.Label>
                      <Form.Control>
                        <div className="relative">
                          <Input
                            {...field}
                            inputMode="decimal"
                            placeholder="0"
                          />
                          {currencyLabel && (
                            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-ui-fg-muted">
                              {currencyLabel}
                            </span>
                          )}
                        </div>
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
                <Form.Field
                  control={form.control}
                  name="stock_quantity"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Label>Stock</Form.Label>
                      <Form.Control>
                        <Input
                          {...field}
                          inputMode="numeric"
                          placeholder="0"
                        />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />
              </div>

              <Text size="xsmall" className="text-ui-fg-muted">
                This creates a single-variant product priced in {currencyLabel || "your default currency"}
                {" "}with stock at your default warehouse. Switch to{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => handleSuccess("/products/create/advanced")}
                >
                  Advanced
                </button>{" "}
                if you need variants or regional pricing.
              </Text>
            </div>
          </RouteFocusModal.Body>

          <RouteFocusModal.Footer>
            <div className="flex w-full items-center justify-end gap-x-2">
              <RouteFocusModal.Close asChild>
                <Button variant="secondary" size="small" type="button">
                  {t("actions.cancel")}
                </Button>
              </RouteFocusModal.Close>
              <Button
                type="submit"
                variant="primary"
                size="small"
                isLoading={isCreating}
                disabled={isCreating || isUploading}
              >
                <PencilSquare />
                Create
              </Button>
            </div>
          </RouteFocusModal.Footer>
        </KeyboundForm>
      </RouteFocusModal.Form>
  )
}

const ProductQuickCreateSkeleton = () => {
  return (
    <>
      <RouteFocusModal.Header />
      <RouteFocusModal.Body className="flex flex-col overflow-y-auto">
        <div className="mx-auto w-full max-w-xl px-4 py-8 flex flex-col gap-y-6">
          <div className="flex flex-col items-center gap-y-2">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-4 w-64" />
          </div>
          {/* Photo row */}
          <div className="flex flex-col gap-y-2">
            <Skeleton className="h-4 w-16" />
            <div className="flex gap-x-2">
              <Skeleton className="h-[60px] w-[60px] rounded-md" />
            </div>
          </div>
          {/* Title + Description */}
          <div className="flex flex-col gap-y-2">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-9 w-full rounded-md" />
          </div>
          <div className="flex flex-col gap-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-24 w-full rounded-md" />
          </div>
          {/* Price + Stock */}
          <div className="grid grid-cols-2 gap-x-4">
            <div className="flex flex-col gap-y-2">
              <Skeleton className="h-4 w-14" />
              <Skeleton className="h-9 w-full rounded-md" />
            </div>
            <div className="flex flex-col gap-y-2">
              <Skeleton className="h-4 w-14" />
              <Skeleton className="h-9 w-full rounded-md" />
            </div>
          </div>
        </div>
      </RouteFocusModal.Body>
      <RouteFocusModal.Footer>
        <div className="flex w-full items-center justify-end gap-x-2">
          <Skeleton className="h-8 w-20 rounded-md" />
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
      </RouteFocusModal.Footer>
    </>
  )
}
