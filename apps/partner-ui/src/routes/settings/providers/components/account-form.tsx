import { zodResolver } from "@hookform/resolvers/zod"
import { Button, Input, RadioGroup, Switch, Text, toast } from "@medusajs/ui"
import type { ReactNode } from "react"
import { useForm, type FieldValues, type Path, type UseFormReturn } from "react-hook-form"
import { useTranslation } from "react-i18next"
import * as zod from "zod"

import { Form } from "../../../../components/common/form"
import { RouteDrawer, useRouteModal } from "../../../../components/modals"
import { KeyboundForm } from "../../../../components/utilities/keybound-form"
import {
  useSavePartnerProvider,
  useUpdatePartnerProvider,
  type PartnerProvider,
} from "../../../../hooks/api/partner-providers"
import { HowItWorks } from "./how-it-works"

export type AccountFormProps = {
  /** Editing this one. Without it: adding. */
  current?: PartnerProvider
  /** They already have an account of this kind, so ask whether to switch. */
  hasOthers: boolean
}

const KEY_TOO_SHORT = "Paste the whole key."

/** Shared by every account drawer: fields, "use it now", Cancel and Save. */
export function AccountShell<T extends FieldValues>({
  form,
  onSubmit,
  isPending,
  askDefault,
  children,
}: {
  form: UseFormReturn<T>
  onSubmit: (values: T) => Promise<void>
  isPending: boolean
  askDefault: boolean
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm onSubmit={form.handleSubmit(onSubmit)} className="flex flex-1 flex-col overflow-hidden">
        <RouteDrawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          {children}
          {askDefault ? (
            <Form.Field
              control={form.control}
              name={"make_default" as Path<T>}
              render={({ field: { value, onChange, ...field } }) => (
                <Form.Item>
                  <div className="flex items-center justify-between gap-x-4">
                    <Form.Label>{t("partner.providers.form.useNow", "Use this account from now on")}</Form.Label>
                    <Form.Control>
                      <Switch {...field} checked={!!value} onCheckedChange={onChange} />
                    </Form.Control>
                  </div>
                  <Form.Hint>
                    {t("partner.providers.form.useNowHint", "Off: it is saved, and your shop keeps the one it uses.")}
                  </Form.Hint>
                </Form.Item>
              )}
            />
          ) : null}
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <RouteDrawer.Close asChild>
            <Button size="small" variant="secondary" type="button">
              {t("actions.cancel")}
            </Button>
          </RouteDrawer.Close>
          <Button size="small" type="submit" isLoading={isPending}>
            {t("actions.save")}
          </Button>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}

/** The key field. A saved key is never shown, only its last four characters. */
export function KeyField<T extends FieldValues>({
  form,
  label,
  placeholder,
  current,
  children,
}: {
  form: UseFormReturn<T>
  label: string
  placeholder: string
  current?: PartnerProvider
  children?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <Form.Field
      control={form.control}
      name={"api_key" as Path<T>}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{label}</Form.Label>
          <Form.Control>
            <Input
              {...field}
              type="password"
              autoComplete="off"
              placeholder={
                current?.api_key_hint
                  ? t("partner.providers.form.keyKeep", "Saved ({{hint}}). Paste a new one to replace it.", {
                      hint: current.api_key_hint,
                    })
                  : placeholder
              }
            />
          </Form.Control>
          <Form.ErrorMessage />
          {children}
        </Form.Item>
      )}
    />
  )
}

/** A key is needed to add; blank while editing keeps the saved one. */
export const keySchema = (editing: boolean) =>
  zod
    .string()
    .trim()
    .max(512)
    .refine((v) => (editing && v === "") || v.length >= 8, { message: KEY_TOO_SHORT })

/** Save or update, say it, close the drawer. */
export const useAccountSave = (current?: PartnerProvider) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const save = useSavePartnerProvider()
  const update = useUpdatePartnerProvider()
  const run = async (work: () => Promise<{ provider: PartnerProvider }>) => {
    try {
      const { provider } = await work()
      toast.success(
        current || provider?.is_default === false
          ? t("partner.providers.form.saved", "Saved.")
          : t("partner.providers.form.savedInUse", "Saved. Your shop now uses this account.")
      )
      handleSuccess()
    } catch (err: any) {
      toast.error(err?.message || t("partner.providers.form.saveFailed", "Couldn't save. Please check the details."))
    }
  }
  return { save, update, run, isPending: save.isPending || update.isPending }
}

const emailSchema = (editing: boolean) =>
  zod.object({
    api_key: keySchema(editing),
    from_email: zod.string().trim().email("Enter an email address on your own domain."),
    from_name: zod.string().trim().max(100),
    make_default: zod.boolean(),
  })

export const EmailAccountForm = ({ current, hasOthers }: AccountFormProps) => {
  const { t } = useTranslation()
  const { save, update, run, isPending } = useAccountSave(current)
  const form = useForm<zod.infer<ReturnType<typeof emailSchema>>>({
    resolver: zodResolver(emailSchema(!!current)),
    defaultValues: {
      api_key: "",
      from_email: current?.from_email ?? "",
      from_name: current?.from_name ?? "",
      make_default: true,
    },
  })

  return (
    <AccountShell
      form={form}
      isPending={isPending}
      askDefault={!current && hasOthers}
      onSubmit={(v) =>
        run(() =>
          current
            ? update.mutateAsync({
                id: current.id,
                body: { api_key: v.api_key || undefined, from_email: v.from_email, from_name: v.from_name || null },
              })
            : save.mutateAsync({
                category: "email",
                provider: "resend",
                api_key: v.api_key,
                from_email: v.from_email,
                from_name: v.from_name || null,
                make_default: v.make_default,
              })
        )
      }
    >
      <KeyField form={form} current={current} label={t("partner.providers.email.apiKey", "Resend API key")} placeholder="re_...">
        <HowItWorks
          items={[
            [
              t("partner.providers.email.how.keyTitle", "Where to get a key"),
              t(
                "partner.providers.email.how.key",
                "Sign in at resend.com, add your domain and its DNS records, then create a key under API Keys. A key that can only send is enough."
              ),
            ],
            [
              t("partner.providers.email.how.usedTitle", "What it is used for"),
              t(
                "partner.providers.email.how.used",
                "The emails your shop sends: order updates, receipts and links. Emails from JYT to you still come from JYT."
              ),
            ],
            [
              t("partner.providers.email.how.failTitle", "If it stops working"),
              t(
                "partner.providers.email.how.fail",
                "Use Test in the account's menu. It checks the key and your domain without sending anything."
              ),
            ],
          ]}
        />
      </KeyField>
      <Form.Field
        control={form.control}
        name="from_email"
        render={({ field }) => (
          <Form.Item>
            <Form.Label>{t("partner.providers.email.fromEmail", "From email")}</Form.Label>
            <Form.Control>
              <Input {...field} type="email" placeholder="hello@yourshop.com" />
            </Form.Control>
            <Form.Hint>{t("partner.providers.email.fromHint", "On a domain you verified in Resend.")}</Form.Hint>
            <Form.ErrorMessage />
          </Form.Item>
        )}
      />
      <Form.Field
        control={form.control}
        name="from_name"
        render={({ field }) => (
          <Form.Item>
            <Form.Label optional>{t("partner.providers.email.fromName", "Sender name")}</Form.Label>
            <Form.Control>
              <Input {...field} placeholder={t("partner.providers.email.fromNamePlaceholder", "Your shop name")} />
            </Form.Control>
            <Form.ErrorMessage />
          </Form.Item>
        )}
      />
    </AccountShell>
  )
}

const shippingSchema = (editing: boolean) =>
  zod.object({ api_key: keySchema(editing), mode: zod.enum(["live", "test"]), make_default: zod.boolean() })

export const ShippingAccountForm = ({ current, hasOthers }: AccountFormProps) => {
  const { t } = useTranslation()
  const { save, update, run, isPending } = useAccountSave(current)
  const form = useForm<zod.infer<ReturnType<typeof shippingSchema>>>({
    resolver: zodResolver(shippingSchema(!!current)),
    defaultValues: { api_key: "", mode: current?.mode === "test" ? "test" : "live", make_default: true },
  })

  return (
    <AccountShell
      form={form}
      isPending={isPending}
      askDefault={!current && hasOthers}
      onSubmit={(v) =>
        run(() =>
          current
            ? update.mutateAsync({ id: current.id, body: { api_key: v.api_key || undefined, mode: v.mode } })
            : save.mutateAsync({
                category: "shipping",
                provider: "delhivery",
                api_key: v.api_key,
                mode: v.mode,
                make_default: v.make_default,
              })
        )
      }
    >
      <KeyField
        form={form}
        current={current}
        label={t("partner.providers.shipping.apiKey", "Delhivery API token")}
        placeholder={t("partner.providers.shipping.apiKeyPlaceholder", "Paste your Delhivery API token")}
      >
        <Text size="small" className="text-ui-fg-subtle">
          {t(
            "partner.providers.shipping.bills",
            "Delhivery bills you for the parcels. Cash on delivery stays on JYT's account."
          )}
        </Text>
        <HowItWorks
          items={[
            [
              t("partner.providers.shipping.how.keyTitle", "Where to get the token"),
              t("partner.providers.shipping.how.key", "In Delhivery One, open Settings, then API setup, and copy the live API token."),
            ],
            [
              t("partner.providers.shipping.how.usedTitle", "What goes on your account"),
              t(
                "partner.providers.shipping.how.used",
                "Delhivery parcels for prepaid orders from your own shop. JYT charges you no courier cost for them."
              ),
            ],
            [
              t("partner.providers.shipping.how.notTitle", "What stays on JYT's"),
              t(
                "partner.providers.shipping.how.not",
                "Cash on delivery, orders a maker sends for you, production work, and every other courier."
              ),
            ],
            [
              t("partner.providers.shipping.how.pickupTitle", "Where Delhivery collects"),
              t(
                "partner.providers.shipping.how.pickup",
                "From your address under Settings, Locations. We add it to your Delhivery account at the first booking."
              ),
            ],
            [
              t("partner.providers.shipping.how.trackTitle", "Tracking and cancelling"),
              t(
                "partner.providers.shipping.how.track",
                "Tracking updates about once an hour. A parcel stays with the account that booked it, also after you switch."
              ),
            ],
          ]}
        />
      </KeyField>
      <Form.Field
        control={form.control}
        name="mode"
        render={({ field: { onChange, ...field } }) => (
          <Form.Item>
            <Form.Label>{t("partner.providers.shipping.mode", "Account")}</Form.Label>
            <Form.Control>
              <RadioGroup {...field} onValueChange={onChange} className="flex flex-col gap-y-2">
                <RadioGroup.ChoiceBox
                  value="live"
                  label={t("partner.providers.shipping.modeLive", "Live")}
                  description={t("partner.providers.shipping.modeLiveHint", "Books real parcels.")}
                />
                <RadioGroup.ChoiceBox
                  value="test"
                  label={t("partner.providers.shipping.modeTest", "Test")}
                  description={t(
                    "partner.providers.shipping.modeTestHint",
                    "Books nothing real, so no parcel is collected. Needs a test token."
                  )}
                />
              </RadioGroup>
            </Form.Control>
            <Form.ErrorMessage />
          </Form.Item>
        )}
      />
    </AccountShell>
  )
}
