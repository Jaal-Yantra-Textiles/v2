import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { EMAIL_TEMPLATES_MODULE } from "../../modules/email_templates";
import EmailTemplateService from "../../modules/email_templates/service";

export type ListEmailTemplateStepInput = {
  filters?: Record<string, any>;
  config?: {
    skip?: number;
    take?: number;
    select?: string[];
    relations?: string[];
  };
};

export const listEmailTemplateStep = createStep(
  "list-email-template-step",
  async (input: ListEmailTemplateStepInput, { container }) => {
    const service: EmailTemplateService = container.resolve(EMAIL_TEMPLATES_MODULE);
    // JYT's own templates unless the caller asks for a partner's: the admin
    // list must not fill up with every shared partner's own wording.
    const filters: any = { ...(input.filters ?? {}) }
    if (!("partner_id" in filters)) filters.partner_id = null
    const results = await service.listAndCountEmailTemplates(
      filters,
      input.config
    );
    return new StepResponse(results);
  }
);

export type ListEmailTemplateWorkflowInput = ListEmailTemplateStepInput;

export const listEmailTemplateWorkflow = createWorkflow(
  "list-email-template",
  (input: ListEmailTemplateWorkflowInput) => {
    const results = listEmailTemplateStep(input);
    return new WorkflowResponse(results);
  }
);
