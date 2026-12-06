import {
  createWorkflow,
  createStep,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { productDescriptionFromImageWorkflow } from "../ai/product-description";

// 1. Define the input type for the workflow
export type GenerateProductDescriptionInput = {
  imageUrl: string;
  hint?: string;
  productData: {
    designers?: string[];
    modelUsed?: string;
    materialType?: string;
  };
};

// 2. Define the step that runs the AI description workflow
export const generateProductDescriptionStep = createStep(
  "generate-product-description-step",
  async (input: GenerateProductDescriptionInput, { container }) => {
    try {
      const { result: descriptionData } = await productDescriptionFromImageWorkflow(
        container
      ).run({
        input: {
          imageUrl: input.imageUrl,
          productData: input.productData || {},
          hint: input.hint,
        },
      });
      return new StepResponse(descriptionData);
    } catch (error) {
      console.error("Error generating product description:", error);
      throw error;
    }
  }
);

// 3. Define the main workflow
export const generateProductDescriptionWorkflow = createWorkflow(
  "generate-product-description-from-image",
  (input: GenerateProductDescriptionInput) => {
    const descriptionData = generateProductDescriptionStep(input);
    return new WorkflowResponse(descriptionData);
  }
);

export default generateProductDescriptionWorkflow;
