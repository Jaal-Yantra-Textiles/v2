import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getPartnerWebsite, triggerStorefrontRevalidate } from "../../helpers"
import { updateWebsiteWorkflow } from "../../../../../workflows/website/update-website"
import { deepMergeTheme, rawThemeBody, withNullRemovals } from "./merge-theme"
import { themeWithoutShell } from "../../../../../lib/storefront-shell-store/pure"
import { WebsiteTheme } from "./validators"
import { themeImageProblems, OWN_STORAGE_URL_MESSAGE } from "../../../../../lib/partner-url-guard"
import { MedusaError } from "@medusajs/framework/utils"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { website } = await getPartnerWebsite(
    req.auth_context,
    req.scope
  )

  // Read from dedicated theme column, fall back to legacy metadata.theme
  // The `shell` part is written only by a shell publish (#3033) and is not
  // this editor's to read or send back; apps that decode the theme never see it.
  res.json({ theme: themeWithoutShell(website.theme || website.metadata?.theme || {}) })
}

export const PUT = async (
  req: AuthenticatedMedusaRequest<WebsiteTheme>,
  res: MedusaResponse
) => {
  const { website } = await getPartnerWebsite(
    req.auth_context,
    req.scope
  )

  const incoming = req.validatedBody as WebsiteTheme
  // Without the `shell` part: the workflow rewrites it from the new shell
  // version this save becomes (see syncShellAfterThemeWrite).
  const existing = themeWithoutShell(website.theme || website.metadata?.theme || {})

  // 🔴 A new image address must be in our storage or a path on the store's own
  // site; one already saved in the theme is kept (#3131 follow-up).
  const bad = themeImageProblems(incoming, existing)
  if (bad.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `theme image ${OWN_STORAGE_URL_MESSAGE}, or a path on your own site: ${bad.slice(0, 5).join(", ")}`
    )
  }

  // Deep merge: preserves sections not sent by the frontend
  const merged = deepMergeTheme(existing, withNullRemovals(incoming, rawThemeBody(req)))

  const { result, errors } = await updateWebsiteWorkflow(req.scope).run({
    input: {
      id: website.id,
      theme: merged,
    },
  })

  if (errors.length > 0) {
    throw errors[0]
  }

  // Theme touches the root layout (branding, footer, navigation,
  // colours, every home section). Path-scoped revalidation isn't
  // enough — flush the whole app's data cache via paths:['/'].
  //
  // Awaited, not fire-and-forget: this hop is exactly where partner edits go
  // to die (a mismatched secret answers 401 forever, and the save still looked
  // green), so the partner is told whether their change is actually live. The
  // helper caps itself at 5s and never throws, so the worst case is a slower
  // save — not a failed one. The theme is already written at this point;
  // `revalidation` describes visibility, not persistence.
  const revalidation = await triggerStorefrontRevalidate(website, {
    paths: ["/"],
  })

  res.json({ theme: merged, revalidation })
}
