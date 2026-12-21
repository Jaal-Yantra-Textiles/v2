import { Alert, Button, Copy, FocusModal, Heading, Hint, OtpInput, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { useConfirmTwoStep, type TwoStepSetup } from "../../../../hooks/api/two-step"
import { isFetchError } from "../../../../lib/is-fetch-error"
import { groupSecret, isCodeReady } from "../../../../lib/two-step"
import { RecoveryCodes } from "./recovery-codes"
import { TwoStepQr } from "./two-step-qr"

type Step = "scan" | "confirm" | "codes"
const STEPS: Step[] = ["scan", "confirm", "codes"]

type Props = {
  setup: TwoStepSetup
  /** Closed before it was turned on: nothing changed. */
  onCancel: () => void
  /** Turned on and the recovery codes are saved. */
  onDone: () => void
}

/**
 * Turning two-step sign-in on, one thing per screen:
 *   1. scan the QR code (or type the key),
 *   2. type the first code the app shows, which turns it on,
 *   3. save the recovery codes.
 *
 * 🔴 From step 3 on it IS on. The window cannot be closed there until the
 * person ticks that they saved the codes: they are shown once, and closing by
 * a stray click or Escape would lose the only way back in without the phone.
 *
 * The body scrolls by itself (a FocusModal body does not), so the buttons stay
 * in reach on a small phone.
 */
export const TwoStepSetupModal = ({ setup, onCancel, onDone }: Props) => {
  const { t } = useTranslation()
  const [step, setStep] = useState<Step>("scan")
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [codes, setCodes] = useState<string[]>([])
  const [saved, setSaved] = useState(false)
  const { mutateAsync: confirm, isPending } = useConfirmTwoStep()

  const submitCode = async (value = code) => {
    if (isPending || !isCodeReady("totp", value)) return
    setError(null)
    try {
      setCodes(await confirm({ factorId: setup.mfa_factor.id, code: value }))
      setStep("codes")
    } catch (e) {
      setCode("")
      const message = isFetchError(e) ? e.message || "" : ""
      setError(
        /invalid/i.test(message)
          ? t("partner.twoStep.setup.confirm.wrong", "That code did not match. Wait for a new code and try again.")
          : t("partner.twoStep.setup.confirm.failed", "Could not turn it on. Please try again.")
      )
    }
  }

  const close = () => {
    if (step === "codes") {
      if (saved) onDone()
      return
    }
    onCancel()
  }

  const stepNumber = STEPS.indexOf(step) + 1

  return (
    <FocusModal open onOpenChange={(open) => !open && close()}>
      <FocusModal.Content
        className="inset-auto left-1/2 top-1/2 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-[520px] -translate-x-1/2 -translate-y-1/2 flex-col"
        data-testid="two-step-setup"
        // The codes screen is left only through its own button.
        onEscapeKeyDown={(e) => step === "codes" && !saved && e.preventDefault()}
        onInteractOutside={(e) => step === "codes" && !saved && e.preventDefault()}
      >
        <FocusModal.Header>
          <FocusModal.Title asChild>
            <Text size="small" weight="plus">
              {t("partner.twoStep.setup.title", "Turn on two-step sign-in")}
            </Text>
          </FocusModal.Title>
          <Text size="small" className="text-ui-fg-muted" data-testid="two-step-setup-step">
            {t("partner.twoStep.setup.stepOf", "Step {{step}} of {{total}}", {
              step: stepNumber,
              total: STEPS.length,
            })}
          </Text>
        </FocusModal.Header>

        <FocusModal.Body className="min-h-0 flex-1 overflow-y-auto p-6" data-lenis-prevent>
          {step === "scan" && (
            <div className="flex flex-col items-center gap-y-5">
              <div className="flex flex-col gap-y-1 text-center">
                <Heading level="h2">
                  {t("partner.twoStep.setup.scan.heading", "Add JYT to your authenticator app")}
                </Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  {t(
                    "partner.twoStep.setup.scan.body",
                    "On your phone, open an authenticator app (Google Authenticator, Microsoft Authenticator, Authy or a similar one), choose to add an account, and scan this code."
                  )}
                </Text>
              </div>
              <TwoStepQr value={setup.otpauth_url} />
              <div className="flex w-full flex-col items-center gap-y-2">
                <Text size="small" className="text-ui-fg-subtle text-center">
                  {t("partner.twoStep.setup.scan.manual", "Cannot scan? Type this key into the app instead:")}
                </Text>
                <div className="border-ui-border-base bg-ui-bg-subtle flex max-w-full items-center gap-x-2 rounded-md border px-3 py-2">
                  <span className="txt-compact-small text-ui-fg-base break-all font-mono" data-testid="two-step-secret">
                    {groupSecret(setup.secret)}
                  </span>
                  <Copy content={setup.secret} variant="mini" />
                </div>
              </div>
            </div>
          )}

          {step === "confirm" && (
            <div className="flex flex-col items-center gap-y-5">
              <div className="flex flex-col gap-y-1 text-center">
                <Heading level="h2">
                  {t("partner.twoStep.setup.confirm.heading", "Type the code from your app")}
                </Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  {t(
                    "partner.twoStep.setup.confirm.body",
                    "Your app now shows a 6-digit code for JYT that changes every 30 seconds. Type the one it shows now. This turns two-step sign-in on."
                  )}
                </Text>
              </div>
              <OtpInput
                autoFocus
                value={code}
                onChange={setCode}
                onComplete={(value) => void submitCode(value)}
                disabled={isPending}
                data-testid="two-step-setup-code"
              />
              {error && (
                <Hint className="inline-flex" variant="error">
                  {error}
                </Hint>
              )}
            </div>
          )}

          {step === "codes" && (
            <div className="flex flex-col gap-y-5">
              <Alert variant="success" className="p-3">
                <Text size="small">{t("partner.twoStep.setup.codes.on", "Two-step sign-in is now on.")}</Text>
              </Alert>
              <div className="flex flex-col gap-y-1">
                <Heading level="h2">{t("partner.twoStep.setup.codes.heading", "Save your recovery codes")}</Heading>
                <Text size="small" className="text-ui-fg-subtle">
                  {t(
                    "partner.twoStep.setup.codes.body",
                    "If you lose your phone, one of these codes signs you in instead of the app. Each code works once. We cannot show them again, so copy or download them now."
                  )}
                </Text>
              </div>
              <RecoveryCodes codes={codes} saved={saved} onSavedChange={setSaved} />
            </div>
          )}
        </FocusModal.Body>

        <FocusModal.Footer>
          {step === "scan" && (
            <>
              <Button variant="secondary" type="button" onClick={onCancel}>
                {t("actions.cancel")}
              </Button>
              <Button type="button" onClick={() => setStep("confirm")} data-testid="two-step-setup-next">
                {t("actions.continue")}
              </Button>
            </>
          )}
          {step === "confirm" && (
            <>
              <Button
                variant="secondary"
                type="button"
                disabled={isPending}
                onClick={() => {
                  setError(null)
                  setCode("")
                  setStep("scan")
                }}
              >
                {t("actions.back")}
              </Button>
              <Button
                type="button"
                isLoading={isPending}
                disabled={!isCodeReady("totp", code)}
                onClick={() => void submitCode()}
                data-testid="two-step-setup-confirm"
              >
                {t("partner.twoStep.actions.turnOn", "Turn on")}
              </Button>
            </>
          )}
          {step === "codes" && (
            <Button type="button" disabled={!saved} onClick={onDone} data-testid="two-step-setup-done">
              {t("partner.twoStep.setup.codes.done", "Done")}
            </Button>
          )}
        </FocusModal.Footer>
      </FocusModal.Content>
    </FocusModal>
  )
}
