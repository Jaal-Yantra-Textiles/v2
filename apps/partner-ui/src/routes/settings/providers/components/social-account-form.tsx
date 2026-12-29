import { zodResolver } from "@hookform/resolvers/zod"
import { Copy, Input, Select, Text } from "@medusajs/ui"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import * as zod from "zod"

import { Form } from "../../../../components/common/form"
import {
  usePartnerProviders,
  type SocialSignInProvider,
} from "../../../../hooks/api/partner-providers"
import { AccountShell, KeyField, keySchema, useAccountSave, type AccountFormProps } from "./account-form"
import { SOCIAL_NAMES } from "./account-text"
import { HowItWorks } from "./how-it-works"

const CLIENT_ID: Record<SocialSignInProvider, { test: RegExp; message: string }> = {
  google: {
    test: /^[\w-]{6,150}\.apps\.googleusercontent\.com$/,
    message: "This isn't a Google client ID. It ends in .apps.googleusercontent.com",
  },
  facebook: { test: /^\d{6,32}$/, message: "This isn't a Facebook app ID. It is a number." },
}

export const socialSchema = (editing: boolean) =>
  zod
    .object({
      provider: zod.enum(["google", "facebook"]),
      client_id: zod.string().trim(),
      api_key: keySchema(editing),
      make_default: zod.boolean(),
    })
    .superRefine((v, ctx) => {
      const rule = CLIENT_ID[v.provider]
      if (!rule.test.test(v.client_id)) ctx.addIssue({ code: "custom", path: ["client_id"], message: rule.message })
    })

/** The partner's own Google or Facebook app, for buyers signing in to their shop. */
export const SocialAccountForm = ({ current }: AccountFormProps) => {
  const { t } = useTranslation()
  const { data } = usePartnerProviders()
  const { save, update, run, isPending } = useAccountSave(current)
  const accounts = (data?.providers ?? []).filter((p) => p.category === "social_login")
  const has = (provider: string) => accounts.some((a) => a.provider === provider)

  const form = useForm<zod.infer<ReturnType<typeof socialSchema>>>({
    resolver: zodResolver(socialSchema(!!current)),
    defaultValues: {
      provider: (current?.provider as SocialSignInProvider) ?? (has("google") && !has("facebook") ? "facebook" : "google"),
      client_id: current?.client_id ?? "",
      api_key: "",
      make_default: true,
    },
  })
  const provider = form.watch("provider")
  const google = provider === "google"
  const address = data?.social_callback_url

  return (
    <AccountShell
      form={form}
      isPending={isPending}
      askDefault={!current && has(provider)}
      onSubmit={(v) =>
        run(() =>
          current
            ? update.mutateAsync({ id: current.id, body: { client_id: v.client_id, api_key: v.api_key || undefined } })
            : save.mutateAsync({
                category: "social_login",
                provider: v.provider,
                client_id: v.client_id,
                api_key: v.api_key,
                make_default: v.make_default,
              })
        )
      }
    >
      {current ? null : (
        <Form.Field
          control={form.control}
          name="provider"
          render={({ field: { onChange, ref, ...field } }) => (
            <Form.Item>
              <Form.Label>{t("partner.providers.social.provider", "Sign in with")}</Form.Label>
              <Form.Control>
                <Select
                  {...field}
                  onValueChange={(v) => {
                    onChange(v)
                    form.clearErrors()
                  }}
                >
                  <Select.Trigger ref={ref}>
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Content>
                    {Object.entries(SOCIAL_NAMES).map(([value, name]) => (
                      <Select.Item key={value} value={value}>
                        {name}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              </Form.Control>
            </Form.Item>
          )}
        />
      )}
      <Form.Field
        control={form.control}
        name="client_id"
        render={({ field }) => (
          <Form.Item>
            <Form.Label>
              {google
                ? t("partner.providers.social.clientId", "Client ID")
                : t("partner.providers.social.appId", "App ID")}
            </Form.Label>
            <Form.Control>
              <Input
                {...field}
                autoComplete="off"
                placeholder={google ? "1234-abc.apps.googleusercontent.com" : "1234567890"}
              />
            </Form.Control>
            <Form.ErrorMessage />
          </Form.Item>
        )}
      />
      <KeyField
        form={form}
        current={current}
        label={
          google
            ? t("partner.providers.social.clientSecret", "Client secret")
            : t("partner.providers.social.appSecret", "App secret")
        }
        placeholder={t("partner.providers.social.secretPlaceholder", "Paste the secret")}
      />
      {address ? (
        <div className="flex flex-col gap-y-1">
          <Text size="small" weight="plus">
            {t("partner.providers.social.address", "Return address")}
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            {google
              ? t("partner.providers.social.addressGoogle", "Add it in Google under Authorized redirect URIs.")
              : t("partner.providers.social.addressFacebook", "Add it in Meta under Valid OAuth Redirect URIs.")}
          </Text>
          <div className="bg-ui-bg-subtle flex items-center justify-between gap-x-2 rounded-md border px-3 py-2">
            <Text size="small" className="min-w-0 break-all" data-testid="social-callback-url">
              {address}
            </Text>
            <Copy content={address} className="shrink-0" />
          </div>
          <HowItWorks
            items={[
              [
                t("partner.providers.social.how.keyTitle", "Where to get these"),
                google
                  ? t(
                      "partner.providers.social.how.keyGoogle",
                      "In Google Cloud, open Google Auth Platform, then Clients, and create a Web application client. Publish the app under Audience, or only your test users can sign in."
                    )
                  : t(
                      "partner.providers.social.how.keyFacebook",
                      "At developers.facebook.com, create an app for Facebook Login. The ID and secret are under App settings, Basic. Meta must give the app advanced access to email and public profile first, or only people on your app can sign in."
                    ),
              ],
              ...(google
                ? []
                : ([
                    [
                      t("partner.providers.social.how.deleteTitle", "Data deletion address"),
                      `${t("partner.providers.social.how.delete", "Meta asks for one under App settings, Basic:")} ${address.replace(/callback$/, "facebook/data-deletion")}`,
                    ],
                  ] as [string, string][])),
              [
                t("partner.providers.social.how.usedTitle", "What your buyers see"),
                t(
                  "partner.providers.social.how.used",
                  "Your app's name on the sign-in page. If their email is not confirmed yet, we email them a code once."
                ),
              ],
              [
                t("partner.providers.social.how.failTitle", "If it stops working"),
                t(
                  "partner.providers.social.how.fail",
                  "The button goes away and this page says why. Buyers can always sign in with a code by email."
                ),
              ],
            ]}
          />
        </div>
      ) : null}
    </AccountShell>
  )
}
