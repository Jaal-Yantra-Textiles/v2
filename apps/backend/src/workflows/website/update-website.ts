import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { WEBSITE_MODULE } from "../../modules/website";
import WebsiteService from "../../modules/website/service";
import { InferTypeOf } from "@medusajs/framework/types"
import Website  from "../../modules/website/models/website";
import { syncShellAfterThemeWrite } from "../../lib/storefront-shell-store/state";
export type Website = InferTypeOf<typeof Website>

export type UpdateWebsiteStepInput = {
  id: string;
  domain?: string;
  name?: string;
  description?: string;
  status?: "Active" | "Inactive" | "Maintenance" | "Development";
  primary_language?: string;
  supported_languages?: Record<string, unknown>;
  favicon_url?: string;
  analytics_id?: string;
  analytics_provider?: "in_house" | "custom" | "off";
  analytics_custom_head?: string | null;
  analytics_custom_body_end?: string | null;
  google_site_verification?: string | null;
  theme?: Record<string, unknown> | null;
  /**
   * Who is writing `theme` (default: the partner). Not a website field: it
   * only labels the shell version an old-path theme edit becomes (#3033).
   */
  theme_author?: "partner" | "admin";
  metadata?: Record<string, unknown> | null;
};

export const updateWebsiteStep = createStep(
  "update-website-step",
  async (input: UpdateWebsiteStepInput, { container }) => {
    const websiteService: WebsiteService = container.resolve(WEBSITE_MODULE);
  
    // Get the current state for compensation
    const originalWebsite = await websiteService.retrieveWebsite(input.id);
    
    // Update the Website entity. `theme` is written verbatim afterwards: the
    // generated update deep-merges JSON into the stored value, so a key the
    // caller removed would survive (jyt#2636).
    const { theme, theme_author, ...rest } = input
    // The partner's own scripts ran until now, or run from now on (#2984).
    const ownCode = [originalWebsite.analytics_provider, input.analytics_provider].includes("custom")
    let updatedWebsite = (await websiteService.updateWebsites({
      selector: { id: input.id },
      data: { ...rest, ...(ownCode ? { own_code_last_at: new Date() } : {}) },
    })) as unknown as Website;
    if (theme !== undefined) {
      await websiteService.replaceWebsiteTheme(input.id, theme)
      // A store on the shell (#3033): take this old-path edit in as a new
      // published shell version, so the shell stays the source of truth.
      // Does nothing for a store with no shell versions, and never throws.
      await syncShellAfterThemeWrite(container, input.id, theme_author ?? "partner")
      updatedWebsite = (await websiteService.retrieveWebsite(input.id)) as unknown as Website
    }

    // Keep the primary alias row in sync when the canonical domain changes
    if (input.domain && input.domain !== originalWebsite.domain) {
      await websiteService.ensurePrimaryWebsiteDomain(input.id, input.domain)
    }

    // Return the updated entity and compensation data
    return new StepResponse(updatedWebsite, {
      id: input.id,
      originalData: originalWebsite
    });
  },
  async (compensationData: { id: string; originalData: any }, { container }) => {
    const websiteService: WebsiteService = container.resolve(WEBSITE_MODULE);

    // Restore the original state to compensate
    const { theme, own_code_last_at: _keep, ...rest } = compensationData.originalData || {}
    await websiteService.updateWebsites({
      selector: { id: compensationData.id },
      data: { ...rest },
    })
    // Put the old theme back exactly (a merge would keep keys the step added).
    await websiteService.replaceWebsiteTheme(compensationData.id, theme ?? null)
  },
);

export type UpdateWebsiteWorkflowInput = UpdateWebsiteStepInput;

export const updateWebsiteWorkflow = createWorkflow(
  "update-website",
  (input: UpdateWebsiteWorkflowInput) => {
    const updatedWebsite = updateWebsiteStep(input);
    return new WorkflowResponse(updatedWebsite);
  },
);
