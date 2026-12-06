import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk";
import { generateSeoMetadataWorkflow } from "../../../ai/seo-metadata";

type PageContext = {
  title: string;
  content: string;
  page_type: string;
};

export type GenerateAIMetadataStepInput = {
  pageContext: PageContext;
};


export const generateAIMetadataStep = createStep(
  "generate-ai-metadata-step",
  async (input: GenerateAIMetadataStepInput, {container, context}) => {
    if (process.env.NODE_ENV === "test") {
      const json = JSON.parse("{\n  \"meta_title\": \"Cici Label - Leading Fashion Brand in Textiles\",\n  \"meta_description\": \"Discover Cici Label, the best in the world of textiles. Explore our stylish and sustainable fashion collection.\",\n  \"meta_keywords\": \"Cici Label, Fashion Brand, Textiles, Sustainable Fashion, Best in the World, Home\"\n}")
      return new StepResponse(json);
    }

    const { result: metadata } = await generateSeoMetadataWorkflow(container).run({
      input: input.pageContext,
    });
    return new StepResponse(metadata);
  }
);
