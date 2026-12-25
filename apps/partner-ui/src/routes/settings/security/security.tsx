import { Alert, Badge, Button, Container, FocusModal, Heading, Text, toast } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { SingleColumnPage } from "../../../components/layout/pages"
import {
  useNewRecoveryCodes,
  useStartTwoStep,
  useTurnOffTwoStep,
  useTwoStepStatus,
  type TwoStepSetup,
} from "../../../hooks/api/two-step"
import { useMe } from "../../../hooks/api/users"
import { RecoveryCodes } from "./components/recovery-codes"
import { TwoStepCodeModal } from "./components/two-step-code-modal"
import { TwoStepSetupModal } from "./components/two-step-setup-modal"

/**
 * Settings → Security: two-step sign-in for the person signed in.
 *
 * With it on, signing in takes the password AND a 6-digit code from an
 * authenticator app on their phone. It belongs to the person, not the partner:
 * each team member turns it on for their own sign-in.
 *
 * When the server has not been set up for it (`available: false`) the screen
 * says so plainly and offers no button, rather than failing on a click.
 */
export const SettingsSecurity = () => {
  const { t } = useTranslation()
  const { user } = useMe()
  const { data: status, isPending, isError } = useTwoStepStatus()
  const { mutateAsync: start, isPending: isStarting } = useStartTwoStep()
  const { mutateAsync: turnOff } = useTurnOffTwoStep()
  const { mutateAsync: newCodes } = useNewRecoveryCodes()

  const [setup, setSetup] = useState<TwoStepSetup | null>(null)
  const [turningOff, setTurningOff] = useState(false)
  const [askingNewCodes, setAskingNewCodes] = useState(false)
  const [freshCodes, setFreshCodes] = useState<string[] | null>(null)
  const [freshSaved, setFreshSaved] = useState(false)

  const isOn = status?.status === "on"
  const available = status?.available === true

  const onTurnOn = async () => {
    try {
      setSetup(
        await start({
          // What the authenticator app shows beside the code.
          label: (user as any)?.email || "JYT Partner",
          pendingFactorId: status?.pending_factor_id,
        })
      )
    } catch {
      toast.error(t("partner.twoStep.setup.startFailed", "Could not start the set-up. Please try again."))
    }
  }

  return (
    <SingleColumnPage widgets={{ before: [], after: [] }} hasOutlet={false}>
      <Container className="divide-y p-0" data-testid="two-step-section">
        <div className="flex flex-col gap-y-3 px-6 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-x-6">
          <div className="flex flex-col gap-y-1">
            <Heading level="h2">{t("partner.twoStep.heading", "Two-step sign-in")}</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              {t(
                "partner.twoStep.intro",
                "After your password, ask for a 6-digit code from an authenticator app on your phone. Someone who learns your password still cannot sign in."
              )}
            </Text>
          </div>
          {available && !isOn && (
            <Button
              size="small"
              className="shrink-0"
              isLoading={isStarting}
              disabled={isPending}
              onClick={onTurnOn}
              data-testid="two-step-turn-on"
            >
              {t("partner.twoStep.actions.turnOn", "Turn on")}
            </Button>
          )}
          {isOn && (
            <Button
              size="small"
              variant="danger"
              className="shrink-0"
              onClick={() => setTurningOff(true)}
              data-testid="two-step-turn-off"
            >
              {t("partner.twoStep.actions.turnOff", "Turn off")}
            </Button>
          )}
        </div>

        <div className="grid grid-cols-2 items-center px-6 py-4">
          <Text size="small" leading="compact" weight="plus">
            {t("partner.twoStep.status.label", "Status")}
          </Text>
          <div data-testid="two-step-status">
            {isPending ? (
              <Text size="small" className="text-ui-fg-muted">
                …
              </Text>
            ) : isError || !status ? (
              <Badge color="grey" size="2xsmall">
                {t("partner.twoStep.status.unknown", "Could not check")}
              </Badge>
            ) : isOn ? (
              <Badge color="green" size="2xsmall">
                {t("partner.twoStep.status.on", "On")}
              </Badge>
            ) : !available ? (
              <Badge color="grey" size="2xsmall">
                {t("partner.twoStep.status.unavailable", "Not available yet")}
              </Badge>
            ) : (
              <Badge color="grey" size="2xsmall">
                {t("partner.twoStep.status.off", "Off")}
              </Badge>
            )}
          </div>
        </div>

        {status && !available && !isOn && (
          <div className="px-6 py-4" data-testid="two-step-unavailable">
            <Alert variant="info" className="p-3">
              <Text size="small">
                {t(
                  "partner.twoStep.unavailable",
                  "Two-step sign-in has not been switched on for this site yet. Nothing is wrong with your account. Ask JYT support if you would like to use it."
                )}
              </Text>
            </Alert>
          </div>
        )}

        {status && (available || isOn) && (
          <div className="flex flex-col gap-y-3 px-6 py-4">
            <Alert variant="warning" className="p-3" data-testid="two-step-app-warning">
              <div className="flex flex-col gap-y-1">
                <Text size="small" weight="plus">
                  {t("partner.twoStep.appWarning.title", "The JYT phone app cannot ask for this code yet")}
                </Text>
                <Text size="small">
                  {isOn
                    ? t(
                        "partner.twoStep.appWarning.bodyOn",
                        "While this is on you can sign in on this website only. The phone app will say so and will not sign you in, and links sent on WhatsApp will ask you to sign in here first."
                      )
                    : t(
                        "partner.twoStep.appWarning.bodyOff",
                        "If you turn this on, the phone app will sign you out and will not sign you in again until you turn it off here. Links sent on WhatsApp will ask you to sign in first. This website keeps working."
                      )}
                </Text>
              </div>
            </Alert>
            <Text size="small" className="text-ui-fg-subtle">
              {t(
                "partner.twoStep.personal",
                "This covers your own sign-in. Each person on your team turns it on for themselves."
              )}
            </Text>
          </div>
        )}

        {isOn && (
          <div className="flex flex-col gap-y-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-x-6">
            <div className="flex flex-col gap-y-1">
              <Text size="small" leading="compact" weight="plus">
                {t("partner.twoStep.codes.heading", "Recovery codes")}
              </Text>
              <Text size="small" className="text-ui-fg-subtle">
                {t(
                  "partner.twoStep.codes.intro",
                  "If you lose your phone, a recovery code signs you in instead. Each works once. They were shown when you turned this on."
                )}
              </Text>
            </div>
            <Button
              size="small"
              variant="secondary"
              className="shrink-0"
              onClick={() => setAskingNewCodes(true)}
              data-testid="two-step-new-codes"
            >
              {t("partner.twoStep.actions.newCodes", "Get new recovery codes")}
            </Button>
          </div>
        )}
      </Container>

      {setup && (
        <TwoStepSetupModal
          setup={setup}
          onCancel={() => setSetup(null)}
          onDone={() => {
            setSetup(null)
            toast.success(t("partner.twoStep.toast.on", "Two-step sign-in is on."))
          }}
        />
      )}

      {turningOff && status?.enabled_factor_id && (
        <TwoStepCodeModal
          danger
          title={t("partner.twoStep.turnOff.title", "Turn off two-step sign-in")}
          appBody={t(
            "partner.twoStep.turnOff.body",
            "Type the current 6-digit code from your authenticator app. After this, your password alone signs you in."
          )}
          recoveryBody={t(
            "partner.twoStep.turnOff.recoveryBody",
            "Type one of your recovery codes. After this, your password alone signs you in."
          )}
          confirmLabel={t("partner.twoStep.actions.turnOff", "Turn off")}
          onClose={() => setTurningOff(false)}
          onSubmit={async (method, code) => {
            await turnOff({ factorId: status.enabled_factor_id as string, method, code })
            setTurningOff(false)
            toast.success(t("partner.twoStep.toast.off", "Two-step sign-in is off."))
          }}
        />
      )}

      {/* The server asks for a current code before it replaces the recovery
          codes (Medusa 2.24), so this collects one rather than a yes/no. */}
      {askingNewCodes && (
        <TwoStepCodeModal
          title={t("partner.twoStep.newCodes.title", "Get new recovery codes?")}
          appBody={t(
            "partner.twoStep.newCodes.appBody",
            "Type the current 6-digit code from your authenticator app. Your old recovery codes stop working straight away."
          )}
          recoveryBody={t(
            "partner.twoStep.newCodes.recoveryBody",
            "Type one of your recovery codes. Your old recovery codes stop working straight away."
          )}
          confirmLabel={t("partner.twoStep.newCodes.confirm", "Get new codes")}
          onClose={() => setAskingNewCodes(false)}
          onSubmit={async (method, code) => {
            const codes = await newCodes({ method, code })
            setFreshSaved(false)
            setFreshCodes(codes)
            setAskingNewCodes(false)
          }}
        />
      )}

      {freshCodes && (
        <FocusModal open onOpenChange={(open) => !open && freshSaved && setFreshCodes(null)}>
          <FocusModal.Content
            className="inset-auto left-1/2 top-1/2 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-[520px] -translate-x-1/2 -translate-y-1/2 flex-col"
            data-testid="two-step-fresh-codes"
            onEscapeKeyDown={(e) => !freshSaved && e.preventDefault()}
            onInteractOutside={(e) => !freshSaved && e.preventDefault()}
          >
            <FocusModal.Header>
              <FocusModal.Title asChild>
                <Text size="small" weight="plus">
                  {t("partner.twoStep.codes.newHeading", "Your new recovery codes")}
                </Text>
              </FocusModal.Title>
            </FocusModal.Header>
            <FocusModal.Body className="min-h-0 flex-1 overflow-y-auto p-6" data-lenis-prevent>
              <div className="flex flex-col gap-y-5">
                <Text size="small" className="text-ui-fg-subtle">
                  {t(
                    "partner.twoStep.codes.newBody",
                    "The old codes no longer work. We cannot show these again, so copy or download them now."
                  )}
                </Text>
                <RecoveryCodes codes={freshCodes} saved={freshSaved} onSavedChange={setFreshSaved} />
              </div>
            </FocusModal.Body>
            <FocusModal.Footer>
              <Button type="button" disabled={!freshSaved} onClick={() => setFreshCodes(null)}>
                {t("partner.twoStep.setup.codes.done", "Done")}
              </Button>
            </FocusModal.Footer>
          </FocusModal.Content>
        </FocusModal>
      )}
    </SingleColumnPage>
  )
}
