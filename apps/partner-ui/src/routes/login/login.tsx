import { zodResolver } from "@hookform/resolvers/zod"
import { Alert, Button, Hint, Input, Select, Tabs, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { Trans, useTranslation } from "react-i18next"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { z as z } from "@medusajs/framework/zod"

import { Form } from "../../components/common/form"
import { AuthShell } from "../../components/layout/auth-shell"
import AvatarBox from "../../components/common/logo-box/avatar-box"
import {
  useResendPartnerVerification,
  useSignInWithEmailPass,
} from "../../hooks/api"
import type { TwoStepPending } from "../../hooks/api/auth"
import { i18n } from "../../components/utilities/i18n"
import { languages } from "../../i18n/languages"
import { isFetchError } from "../../lib/is-fetch-error"
import { useExtension } from "../../providers/extension-provider"
import { PhoneLogin } from "./components/phone-login"
import { TwoStepChallenge } from "./components/two-step-challenge"

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
})

export const Login = () => {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const { getWidgets } = useExtension()

  const from = location.state?.from?.pathname || "/"
  // Set by endPartnerSession when the server refused to renew the token.
  const sessionExpired =
    new URLSearchParams(location.search).get("session_expired") === "1"
  // Set when a WhatsApp link or an invite could not sign the partner in by
  // itself because their account has two-step sign-in on.
  const twoStepNotice =
    new URLSearchParams(location.search).get("two_step") === "1"

  const form = useForm<z.infer<typeof LoginSchema>>({
    resolver: zodResolver(LoginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  })

  const { mutateAsync, isPending } = useSignInWithEmailPass()
  const { mutateAsync: resend, isPending: isResending } =
    useResendPartnerVerification()

  // When set, the partner's email isn't verified yet — we show the
  // "verify your email" panel instead of the sign-in form. The password is
  // kept so "Resend" can mint a fresh actorless token.
  const [unverified, setUnverified] = useState<{
    email: string
    password: string
  } | null>(null)

  // Phone + PIN login (#2320).
  const [method, setMethod] = useState<"email" | "phone">("email")

  // Two-step sign-in: the password (or PIN) was right and a code is owed.
  // While this is set the code screen replaces the form; nothing is stored
  // and the partner is NOT signed in.
  const [twoStep, setTwoStep] = useState<TwoStepPending | null>(null)
  const [startAgain, setStartAgain] = useState(false)

  const handleSubmit = form.handleSubmit(async ({ email, password }) => {
    await mutateAsync(
      {
        email,
        password,
      },
      {
        onError: (error) => {
          if (isFetchError(error)) {
            if (error.status === 401) {
              form.setError("email", {
                type: "manual",
                message: error.message,
              })

              return
            }
          }

          form.setError("root.serverError", {
            type: "manual",
            message: error.message,
          })
        },
        onSuccess: (data) => {
          if (data.verificationRequired) {
            setUnverified({ email, password })
            return
          }
          if (data.twoStep) {
            setStartAgain(false)
            setTwoStep(data.twoStep)
            return
          }
          navigate(from, { replace: true })
        },
      }
    )
  })

  const handleResend = async () => {
    if (!unverified) return
    try {
      const stillRequired = await resend(unverified)
      if (stillRequired) {
        toast.success(
          `Verification link sent to ${unverified.email}. Check your inbox.`
        )
      } else {
        // The identity is already verified — login no longer gates.
        toast.success("Your email is verified — you can sign in now.")
        setUnverified(null)
      }
    } catch {
      toast.error("Couldn't resend the verification email. Please try again.")
    }
  }

  const serverError = form.formState.errors?.root?.serverError?.message
  const validationError =
    form.formState.errors.email?.message ||
    form.formState.errors.password?.message

  return (
    <AuthShell
      logo={<AvatarBox />}
      title={t("login.title")}
      subtitle={t("login.hint")}
      footer={
        <>
          New to JYT?{" "}
          <Link
            to="/register"
            className="text-ui-fg-interactive transition-fg hover:text-ui-fg-interactive-hover font-medium outline-none"
          >
            Sign up
          </Link>
        </>
      }
      below={
        <div className="flex items-center justify-center gap-x-2">
          <Text size="xsmall" className="text-ui-fg-muted">
            Language
          </Text>
          <Select value={i18n.language} onValueChange={(value) => i18n.changeLanguage(value)}>
            <Select.Trigger className="w-[160px]">
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              {languages.map((lang) => (
                <Select.Item key={lang.code} value={lang.code}>
                  {lang.display_name}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        </div>
      }
    >
      {sessionExpired && !unverified && !twoStep && (
        <Alert variant="warning" className="mb-4 w-full p-3">
          <Text size="small">{t("login.sessionExpired")}</Text>
        </Alert>
      )}
      {twoStepNotice && !unverified && !twoStep && (
        <Alert variant="info" className="mb-4 w-full p-3" data-testid="two-step-notice">
          <Text size="small">
            {t(
              "partner.twoStep.login.required",
              "This account has two-step sign-in on. Sign in with your password, then your code."
            )}
          </Text>
        </Alert>
      )}
      {startAgain && !unverified && !twoStep && (
        <Alert variant="warning" className="mb-4 w-full p-3" data-testid="two-step-start-again">
          <Text size="small">
            {t(
              "partner.twoStep.login.errors.startAgain",
              "That took too long, or there were too many wrong codes. Sign in again."
            )}
          </Text>
        </Alert>
      )}
      {twoStep ? (
        <TwoStepChallenge
          pending={twoStep}
          onSignedIn={() => navigate(from, { replace: true })}
          onBack={(reason) => {
            setTwoStep(null)
            setStartAgain(reason === "start-again")
            form.resetField("password")
          }}
        />
      ) : unverified ? (
        <div className="flex w-full flex-col gap-y-4">
          <Alert variant="warning" className="items-start p-3">
            <div className="flex flex-col gap-y-1">
              <Text size="small" weight="plus">
                Your email isn't verified yet
              </Text>
              <Text size="small" className="text-ui-fg-subtle">
                We sent a verification link to{" "}
                <span className="text-ui-fg-base font-medium">{unverified.email}</span>. Open it to finish signing in,
                or resend it below.
              </Text>
            </div>
          </Alert>
          <Button className="w-full" variant="secondary" onClick={handleResend} isLoading={isResending}>
            Resend verification email
          </Button>
          <Button className="w-full" variant="transparent" onClick={() => setUnverified(null)}>
            Back to sign in
          </Button>
          <Text size="xsmall" className="text-ui-fg-muted text-center">
            Already clicked the link? Just sign in again.
          </Text>
        </div>
      ) : (
        <div className="flex w-full flex-col gap-y-4">
          {getWidgets("login.before").map((Component, i) => {
            return <Component key={i} />
          })}
          {/* Email / Phone as a small tab control, centred, so it never
              stretches into a wide bar across the card (#2939). */}
          <Tabs
            value={method}
            onValueChange={(v) => setMethod(v as "email" | "phone")}
          >
            <Tabs.List className="bg-ui-bg-subtle mx-auto w-fit gap-1 rounded-full p-1">
              <Tabs.Trigger value="email" className="min-w-[88px]">
                {t("login.phone.useEmail")}
              </Tabs.Trigger>
              <Tabs.Trigger value="phone" className="min-w-[88px]">
                {t("login.phone.usePhone")}
              </Tabs.Trigger>
            </Tabs.List>
            <Tabs.Content value="phone" className="mt-4">
              <PhoneLogin
                onSignedIn={() => navigate(from, { replace: true })}
                onTwoStep={(pending) => {
                  setStartAgain(false)
                  setTwoStep(pending)
                }}
              />
            </Tabs.Content>
            <Tabs.Content value="email" className="mt-4">
              <Form {...form}>
                <form onSubmit={handleSubmit} className="flex w-full flex-col gap-y-4">
                  <div className="flex flex-col gap-y-2">
                    <Form.Field
                      control={form.control}
                      name="email"
                      render={({ field }) => {
                        return (
                          <Form.Item>
                            <Form.Control>
                              <Input
                                autoComplete="email"
                                {...field}
                                className="bg-ui-bg-field-component"
                                placeholder={t("fields.email")}
                              />
                            </Form.Control>
                          </Form.Item>
                        )
                      }}
                    />
                    <Form.Field
                      control={form.control}
                      name="password"
                      render={({ field }) => {
                        return (
                          <Form.Item>
                            <Form.Control>
                              <Input
                                type="password"
                                autoComplete="current-password"
                                {...field}
                                className="bg-ui-bg-field-component"
                                placeholder={t("fields.password")}
                              />
                            </Form.Control>
                          </Form.Item>
                        )
                      }}
                    />
                  </div>
                  {validationError && (
                    <div className="text-center">
                      <Hint className="inline-flex" variant={"error"}>
                        {validationError}
                      </Hint>
                    </div>
                  )}
                  {serverError && (
                    <Alert className="bg-ui-bg-base items-center p-2" dismissible variant="error">
                      {serverError}
                    </Alert>
                  )}
                  <Button className="w-full" type="submit" isLoading={isPending}>
                    {t("actions.continueWithEmail")}
                  </Button>
                </form>
              </Form>
            </Tabs.Content>
          </Tabs>
          {getWidgets("login.after").map((Component, i) => {
            return <Component key={i} />
          })}
          <div className="text-ui-fg-muted txt-small text-center">
            <Trans
              i18nKey="login.forgotPassword"
              components={[
                <Link
                  key="reset-password-link"
                  to="/reset-password"
                  className="text-ui-fg-interactive transition-fg hover:text-ui-fg-interactive-hover focus-visible:text-ui-fg-interactive-hover font-medium outline-none"
                />,
              ]}
            />
          </div>
        </div>
      )}
    </AuthShell>
  )
}
