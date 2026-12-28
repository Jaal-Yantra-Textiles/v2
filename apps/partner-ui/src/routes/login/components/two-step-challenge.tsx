import { Alert, Button, Input, OtpInput, Text } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import type { TwoStepPending } from "../../../hooks/api/auth"
import { useVerifyTwoStepChallenge } from "../../../hooks/api/two-step"
import { isFetchError } from "../../../lib/is-fetch-error"
import { isCodeReady, verifyFailure, type TwoStepMethod } from "../../../lib/two-step"

type Props = {
  pending: TwoStepPending
  /** The code was right and a session is stored. */
  onSignedIn: () => void
  /** Back to the password / PIN step (also after the challenge ran out). */
  onBack: (reason?: "start-again") => void
}

/**
 * The second step of signing in: the 6-digit code from the authenticator app,
 * or a recovery code when the phone is lost.
 *
 * Nothing is stored until the server accepts the code. Until then the person
 * is not signed in, and going back simply drops the half-finished sign-in.
 */
export const TwoStepChallenge = ({ pending, onSignedIn, onBack }: Props) => {
  const { t } = useTranslation()
  const { challenge, interimToken } = pending
  const canUseRecovery = challenge.methods.includes("recovery_code")
  const canUseApp = challenge.methods.includes("totp")

  const [method, setMethod] = useState<TwoStepMethod>(canUseApp ? "totp" : "recovery_code")
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const { mutateAsync, isPending } = useVerifyTwoStepChallenge()

  const submit = async (value = code) => {
    if (isPending || !isCodeReady(method, value)) return
    setError(null)
    try {
      await mutateAsync({ challengeId: challenge.id, interimToken, method, code: value })
      onSignedIn()
    } catch (e) {
      const message = isFetchError(e) ? e.message || "" : ""
      const failure = verifyFailure(isFetchError(e) ? e.status ?? null : null, message)
      setCode("")
      if (failure === "start-again") {
        onBack("start-again")
        return
      }
      setError(
        failure === "locked"
          ? message.trim() || t("partner.twoStep.login.errors.locked", "Too many tries. Wait a few minutes, then try again.")
          : failure === "wrong"
            ? method === "recovery_code"
              ? t(
                  "partner.twoStep.login.errors.wrongRecovery",
                  "That recovery code is wrong or was already used. Each code works once."
                )
              : t(
                  "partner.twoStep.login.errors.wrong",
                  "That code did not match. Wait for the next code from your app and try again."
                )
            : t("partner.twoStep.login.errors.failed", "Could not check the code. Please try again.")
      )
    }
  }

  const switchTo = (next: TwoStepMethod) => {
    setMethod(next)
    setCode("")
    setError(null)
  }

  const isRecovery = method === "recovery_code"

  return (
    <form
      className="flex w-full flex-col gap-y-4"
      data-testid="two-step-challenge"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <div className="flex flex-col gap-y-1 text-center">
        <Text weight="plus">{t("partner.twoStep.login.title", "Enter your code")}</Text>
        <Text size="small" className="text-ui-fg-subtle">
          {isRecovery
            ? t("partner.twoStep.login.recoveryBody", "Type one of your recovery codes. Each code works once.")
            : t(
                "partner.twoStep.login.body",
                "Open the authenticator app on your phone and type the 6-digit code it shows for JYT."
              )}
        </Text>
      </div>

      {isRecovery ? (
        <Input
          autoFocus
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={isPending}
          className="bg-ui-bg-field-component font-mono"
          placeholder={t("partner.twoStep.login.recoveryPlaceholder", "Recovery code")}
          aria-label={t("partner.twoStep.login.recoveryPlaceholder", "Recovery code")}
          data-testid="two-step-recovery-input"
        />
      ) : (
        <div className="flex justify-center">
          <OtpInput
            autoFocus
            value={code}
            onChange={setCode}
            onComplete={(value) => void submit(value)}
            disabled={isPending}
            aria-label={t("partner.twoStep.login.title", "Enter your code")}
            data-testid="two-step-code-input"
          />
        </div>
      )}

      {error && (
        <Alert className="bg-ui-bg-base items-center p-2" variant="error">
          {error}
        </Alert>
      )}

      <Button className="w-full" type="submit" isLoading={isPending} disabled={!isCodeReady(method, code)}>
        {t("partner.twoStep.login.verify", "Sign in")}
      </Button>

      {canUseRecovery && canUseApp && (
        <div className="txt-small text-ui-fg-muted text-center">
          {isRecovery
            ? t("partner.twoStep.login.useAppPrompt", "Have your phone?")
            : t("partner.twoStep.login.useRecoveryPrompt", "Lost your phone?")}{" "}
          <button
            type="button"
            className="text-ui-fg-interactive transition-fg hover:text-ui-fg-interactive-hover font-medium outline-none"
            onClick={() => switchTo(isRecovery ? "totp" : "recovery_code")}
            data-testid="two-step-switch-method"
          >
            {isRecovery
              ? t("partner.twoStep.login.useApp", "Use a code from the app")
              : t("partner.twoStep.login.useRecovery", "Use a recovery code")}
          </button>
        </div>
      )}

      <Text size="xsmall" className="text-ui-fg-muted text-center">
        {t(
          "partner.twoStep.login.noRecovery",
          "No phone and no recovery codes? Ask JYT support to reset two-step sign-in for you."
        )}
      </Text>

      <Button className="w-full" variant="transparent" type="button" onClick={() => onBack()}>
        {t("partner.twoStep.login.back", "Back to sign in")}
      </Button>
    </form>
  )
}
