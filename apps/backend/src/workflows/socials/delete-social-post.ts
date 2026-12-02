import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { SOCIALS_MODULE } from "../../modules/socials";
import SocialPostService from "../../modules/socials/service";
import { markCampaignItemsRemovedForPost } from "../../modules/socials/lib/campaign-item-removal";

export type DeleteSocialPostStepInput = {
  id: string;
  /** Why it went (e.g. taken down on the model's request). Kept on the campaign item. */
  reason?: string | null;
};

export const deleteSocialPostStep = createStep(
  "delete-social-post-step",
  async (input: DeleteSocialPostStepInput, { container }) => {
    const service: SocialPostService = container.resolve(SOCIALS_MODULE);
    const original = await service.retrieveSocialPost(input.id);

    await service.deleteSocialPosts(input.id);

    // The campaign that published it must not keep reading "published" (2026-12-02).
    const campaign_items = await markCampaignItemsRemovedForPost(
      service as any,
      input.id,
      input.reason
    );

    return new StepResponse({ success: true, campaign_items }, original);
  },
  async (original: any, { container }) => {
    const service: SocialPostService = container.resolve(SOCIALS_MODULE);
    await service.createSocialPosts(original);
  }
);

export type DeleteSocialPostWorkflowInput = DeleteSocialPostStepInput;

export const deleteSocialPostWorkflow = createWorkflow(
  "delete-social-post",
  (input: DeleteSocialPostWorkflowInput) => {
    const result = deleteSocialPostStep(input);
    return new WorkflowResponse(result);
  }
);
