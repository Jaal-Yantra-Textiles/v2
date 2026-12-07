import { zodResolver } from "@hookform/resolvers/zod"
import { Alert, Button, Checkbox, Hint, Input, Label, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { z as z } from "@medusajs/framework/zod"

import { Form } from "../../components/common/form"
import AvatarBox from "../../components/common/logo-box/avatar-box"
import { AuthShell } from "../../components/layout/auth-shell"
import { useRegisterPartner } from "../../hooks/api"
import { isFetchError } from "../../lib/is-fetch-error"
import { resendPartnerVerification } from "../../lib/partner-verification"
import {
  SignupIntentPanel,
  parseSignupIntent,
  type SignupIntent,
} from "./signup-intent-panel"
import {
  SELLER_TERMS_URL,
  SELLER_TERMS_VERSION,
  SellerTermsSummary,
} from "./seller-terms-summary"

const RegisterSchema = z.object({
  company_name: z.string().min(1, "Company name is required"),
  handle: z.string().min(1, "Handle is required"),
  first_name: z.string().min(1, "First name is required"),
  last_name: z.string().min(1, "Last name is required"),
  email: z.string().email("Invalid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  about: z.string().max(1000).optional(),
  contact_phone: z.string().max(32).optional(),
  accept_terms: z.boolean().refine((v) => v === true, {
    message: "Please read and accept the seller and maker terms",
  }),
})

type RegisterValues = z.infer<typeof RegisterSchema>

export const Register = () => {
  const [success, setSuccess] = useState(false)
  const [pendingVerification, setPendingVerification] = useState<
    { email: string; password: string } | null
  >(null)
  const [resendPending, setResendPending] = useState(false)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  // Set when the visitor came from jaalyantra.com (?for=producer|maker).
  const [intent, setIntent] = useState<SignupIntent | null>(() =>
    parseSignupIntent(searchParams.get("for"))
  )

  const form = useForm<RegisterValues>({
    resolver: zodResolver(RegisterSchema),
    defaultValues: {
      company_name: "",
      handle: "",
      first_name: "",
      last_name: "",
      email: "",
      password: "",
      about: "",
      contact_phone: "",
      accept_terms: false,
    },
  })

  const { mutateAsync, isPending } = useRegisterPartner()

  const handleSubmit = form.handleSubmit(async (formValues) => {
    const { about, contact_phone, accept_terms: _accepted, ...values } = formValues
    const signup = intent
      ? {
          intent,
          about: about?.trim() || undefined,
          contact_phone: contact_phone?.trim() || undefined,
          source: searchParams.get("src")?.slice(0, 200) || undefined,
        }
      : undefined
    await mutateAsync({ ...values, signup, terms: { version: SELLER_TERMS_VERSION, accepted: true } }, {
      onSuccess: (data) => {
        setSuccess(true)

        if (data.verificationRequired) {
          // Hold email+password (this session only) so "Resend" can re-login.
          setPendingVerification({
            email: values.email,
            password: values.password,
          })
          return
        }

        setTimeout(() => {
          navigate("/login", { replace: true })
        }, 3000)
      },
      onError: (error: unknown) => {
        if (isFetchError(error)) {
          form.setError("root.serverError", {
            type: "manual",
            message: error.message,
          })
          return
        }

        form.setError("root.serverError", {
          type: "manual",
          message: error instanceof Error ? error.message : "Unknown error",
        })
      },
    })
  })

  const handleResend = async () => {
    if (!pendingVerification) {
      return
    }
    setResendPending(true)
    try {
      const stillPending = await resendPartnerVerification(
        pendingVerification.email,
        pendingVerification.password
      )
      if (stillPending) {
        toast.success("Verification email sent", {
          description: `We re-sent the link to ${pendingVerification.email}.`,
        })
      } else {
        toast.info("Your email is already verified — you can sign in.")
      }
    } catch (e) {
      toast.error("Couldn't resend the email", {
        description: e instanceof Error ? e.message : "Please try again shortly.",
      })
    } finally {
      setResendPending(false)
    }
  }

  // Post-registration: email verification pending — show the "check your inbox"
  // panel instead of the form.
  if (pendingVerification) {
    return (
      <AuthShell
        logo={<AvatarBox checked />}
        title="Check your email"
        subtitle={
          <>
            We sent a verification link to{" "}
            <span className="text-ui-fg-base font-medium">{pendingVerification.email}</span>. Click it to activate your
            partner account, then sign in.
          </>
        }
        footer={
          <>
            Already verified?{" "}
            <Link to="/login" className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover font-medium outline-none">
              Log in
            </Link>
          </>
        }
      >
        <Alert className="bg-ui-bg-base text-left" variant="info">
          Didn't get it? Check spam, or resend the link below. The link expires after a short while.
        </Alert>
        <div className="mt-6 flex flex-col gap-y-3">
          <Button variant="secondary" className="w-full" onClick={handleResend} isLoading={resendPending}>
            Resend verification email
          </Button>
          <Button variant="primary" className="w-full" onClick={() => navigate("/login", { replace: true })}>
            Go to sign in
          </Button>
        </div>
      </AuthShell>
    )
  }

  const serverError = form.formState.errors?.root?.serverError?.message
  const validationError =
    form.formState.errors.company_name?.message ||
    form.formState.errors.handle?.message ||
    form.formState.errors.first_name?.message ||
    form.formState.errors.last_name?.message ||
    form.formState.errors.email?.message ||
    form.formState.errors.password?.message ||
    form.formState.errors.about?.message ||
    form.formState.errors.contact_phone?.message ||
    form.formState.errors.accept_terms?.message

  return (
    <AuthShell
      logo={<AvatarBox checked={success} />}
      title={
        intent === "producer"
          ? "Join as a producer"
          : intent === "maker"
            ? "Join as a maker"
            : "Become a partner"
      }
      subtitle="Create your partner account to get started."
      aside={
        intent ? <SignupIntentPanel intent={intent} onChange={setIntent} /> : undefined
      }
      footer={
        <>
          Already have an account?{" "}
          <Link
            key="login-link"
            to="/login"
            className="text-ui-fg-interactive transition-fg hover:text-ui-fg-interactive-hover font-medium outline-none"
          >
            Log in
          </Link>
        </>
      }
    >
          <Form {...form}>
            <form onSubmit={handleSubmit} className="flex w-full flex-col gap-y-6">
              <div className="flex flex-col gap-y-2">
                <Form.Field
                  control={form.control}
                  name="company_name"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Control>
                        <Input
                          {...field}
                          autoComplete="organization"
                          className="bg-ui-bg-field-component"
                          placeholder="Company Name"
                        />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="handle"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Control>
                        <Input
                          {...field}
                          autoComplete="off"
                          className="bg-ui-bg-field-component"
                          placeholder="Company Handle"
                        />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                <div className="grid grid-cols-2 gap-x-4">
                  <Form.Field
                    control={form.control}
                    name="first_name"
                    render={({ field }) => (
                      <Form.Item>
                        <Form.Control>
                          <Input
                            {...field}
                            autoComplete="given-name"
                            className="bg-ui-bg-field-component"
                            placeholder="First Name"
                          />
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />

                  <Form.Field
                    control={form.control}
                    name="last_name"
                    render={({ field }) => (
                      <Form.Item>
                        <Form.Control>
                          <Input
                            {...field}
                            autoComplete="family-name"
                            className="bg-ui-bg-field-component"
                            placeholder="Last Name"
                          />
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )}
                  />
                </div>

                <Form.Field
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Control>
                        <Input
                          {...field}
                          autoComplete="email"
                          className="bg-ui-bg-field-component"
                          placeholder="Email"
                        />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                <Form.Field
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <Form.Item>
                      <Form.Control>
                        <Input
                          {...field}
                          type="password"
                          autoComplete="new-password"
                          className="bg-ui-bg-field-component"
                          placeholder="Password"
                        />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )}
                />

                {intent ? (
                  <>
                    <Form.Field
                      control={form.control}
                      name="about"
                      render={({ field }) => (
                        <Form.Item>
                          <Form.Control>
                            <Textarea
                              {...field}
                              rows={3}
                              className="bg-ui-bg-field-component"
                              placeholder={
                                intent === "producer"
                                  ? "What do you design and sell? (optional)"
                                  : "What do you make? Crafts, techniques, pieces a month (optional)"
                              }
                            />
                          </Form.Control>
                          <Form.ErrorMessage />
                        </Form.Item>
                      )}
                    />

                    <Form.Field
                      control={form.control}
                      name="contact_phone"
                      render={({ field }) => (
                        <Form.Item>
                          <Form.Control>
                            <Input
                              {...field}
                              type="tel"
                              autoComplete="tel"
                              className="bg-ui-bg-field-component"
                              placeholder="Phone or WhatsApp (optional)"
                            />
                          </Form.Control>
                          <Form.ErrorMessage />
                        </Form.Item>
                      )}
                    />
                  </>
                ) : null}

                <SellerTermsSummary />

                <Form.Field
                  control={form.control}
                  name="accept_terms"
                  render={({ field }) => (
                    <Form.Item>
                      <div className="flex items-start gap-x-2 text-left">
                        <Form.Control>
                          <Checkbox
                            id="accept_terms"
                            checked={field.value === true}
                            onCheckedChange={(v) => field.onChange(v === true)}
                            data-testid="accept-seller-terms"
                          />
                        </Form.Control>
                        <Label htmlFor="accept_terms" size="small" className="text-ui-fg-subtle cursor-pointer">
                          I have read and accept the{" "}
                          <a
                            href={SELLER_TERMS_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-ui-fg-interactive underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            seller and maker terms
                          </a>
                          , including the visit to my location for handwoven products.
                        </Label>
                      </div>
                    </Form.Item>
                  )}
                />

                {validationError ? (
                  <div className="mt-6 text-center">
                    <Hint className="inline-flex" variant="error">
                      {validationError}
                    </Hint>
                  </div>
                ) : null}

                {serverError ? (
                  <Alert
                    className="bg-ui-bg-base items-center p-2"
                    dismissible
                    variant="error"
                  >
                    {serverError}
                  </Alert>
                ) : null}

                {success ? (
                  <Alert
                    className="bg-ui-bg-base items-center p-2"
                    dismissible
                    variant="success"
                  >
                    Registration successful! Redirecting to login...
                  </Alert>
                ) : null}
              </div>

              <Button
                className="w-full"
                type="submit"
                isLoading={isPending}
                disabled={!form.watch("accept_terms")}
              >
                Create Account
              </Button>
            </form>
          </Form>
    </AuthShell>
  )
}
