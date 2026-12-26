/**
 * Mistral image provider
 *
 * Asks `mistral-medium-latest` on Mistral's chat API (https://api.mistral.ai/v1,
 * `MISTRAL_API_KEY`) through the AI SDK, and looks for an image URL in the tool
 * results of the answer.
 *
 * ⚠️ This provider has not been able to return an image, before or after it
 * left Mastra (#3068 slice 2). Mistral's `image_generation` tool exists only on
 * their Agents / Conversations API, not on the chat API this calls, so the
 * answer carries no tool results and the function reports "No image generated
 * in response" — the caller then moves to the next provider. The Mastra version
 * named the tool as `tools: ['image_generation']`, which Mastra did not turn
 * into a real tool either. Making it work means calling the Conversations API,
 * which is a separate piece of work; this file only stops loading Mastra.
 *
 * @see https://docs.mistral.ai/agents/tools/built-in/image_generation
 */
import { createOpenAI } from "@ai-sdk/openai";

import { generateAgentText } from "../../../../lib/ai/generate-agent-text";
import type { GenerationResult } from "./index";

const PROVIDER_NAME = "mistral" as const;

/** Same endpoint and model Mastra's `"mistral/mistral-medium-latest"` resolved to. */
const MISTRAL_BASE_URL = "https://api.mistral.ai/v1";
const MISTRAL_MODEL = "mistral-medium-latest";

export const MISTRAL_IMAGE_INSTRUCTIONS =
  "You are a fashion design image generator. Generate high-quality fashion design images based on the provided prompt. Always use the image_generation tool to create the image.";

/**
 * Ask Mistral for an image.
 *
 * @param prompt - The text prompt for image generation
 * @returns GenerationResult with the image URL on success
 */
export async function generateWithMistralFlux(
  prompt: string
): Promise<GenerationResult> {
  try {
    console.log(`[ImageGen:Mistral] Generating image via the AI SDK...`);
    console.log(`[ImageGen:Mistral] Prompt: ${prompt.substring(0, 100)}...`);

    // 🔴 No key, no call. `createOpenAI` with an undefined `apiKey` falls back
    // to OPENAI_API_KEY — which would send our OpenAI key to Mistral.
    const apiKey = process.env.MISTRAL_API_KEY;
    if (!apiKey) {
      throw new Error("MISTRAL_API_KEY is not set");
    }

    const mistral = createOpenAI({ baseURL: MISTRAL_BASE_URL, apiKey });

    const response = await generateAgentText({
      model: mistral.chat(MISTRAL_MODEL),
      instructions: MISTRAL_IMAGE_INSTRUCTIONS,
      messages: {
        role: "user",
        content: [
          {
            type: "text",
            text: `You are to produce an image using ${prompt}`,
          },
        ],
      },
    });

    console.log(
      `[ImageGen:Mistral] Tool calls:`,
      JSON.stringify(response.toolCalls, null, 2)
    );
    console.log(
      `[ImageGen:Mistral] Tool results:`,
      JSON.stringify(response.toolResults, null, 2)
    );

    // Extract image URL from tool results
    let imageUrl: string | undefined;

    if (response.toolResults && response.toolResults.length > 0) {
      for (const result of response.toolResults) {
        // The AI SDK names a tool's return value `output`.
        const toolResult = (result as { output?: unknown }).output as {
          imageUrl?: string;
          error?: string;
        };
        if (toolResult?.imageUrl) {
          imageUrl = toolResult.imageUrl;
          break;
        }
      }
    }

    if (imageUrl) {
      console.log(`[ImageGen:Mistral] Successfully generated image`);
      return {
        success: true,
        imageUrl,
        provider: PROVIDER_NAME,
      };
    }

    // No image found in response
    console.log(`[ImageGen:Mistral] No image URL found in tool results`);
    return {
      success: false,
      provider: PROVIDER_NAME,
      error: "No image generated in response",
      errorCode: "UNKNOWN",
    };
  } catch (error: unknown) {
    console.error(`[ImageGen:Mistral] Error:`, error);

    // Check for rate limit errors
    if (isMistralRateLimitError(error)) {
      return {
        success: false,
        provider: PROVIDER_NAME,
        error: "Mistral rate limit exceeded",
        errorCode: "RATE_LIMITED",
      };
    }

    // Check for server errors (5xx)
    if (isServerError(error)) {
      return {
        success: false,
        provider: PROVIDER_NAME,
        error: `Mistral server error: ${getErrorMessage(error)}`,
        errorCode: "SERVER_ERROR",
      };
    }

    return {
      success: false,
      provider: PROVIDER_NAME,
      error: getErrorMessage(error),
      errorCode: "UNKNOWN",
    };
  }
}

/**
 * Check if error is a rate limit error from Mistral
 */
function isMistralRateLimitError(error: unknown): boolean {
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (
      message.includes("429") ||
      message.includes("rate limit") ||
      message.includes("too many requests")
    ) {
      return true;
    }
    // Not a return: an AI SDK error is an Error AND carries the status below.
  }
  if (typeof error === "object" && error !== null) {
    const anyError = error as Record<string, unknown>;
    if (anyError.status === 429) return true;
    if (anyError.code === 429) return true;
    // The AI SDK's provider errors carry the HTTP status as `statusCode`.
    if (anyError.statusCode === 429) return true;
  }
  return false;
}

/**
 * Check if error is a server error (5xx)
 */
function isServerError(error: unknown): boolean {
  if (typeof error === "object" && error !== null) {
    const anyError = error as Record<string, unknown>;
    // The AI SDK's provider errors carry the HTTP status as `statusCode`.
    const status = anyError.status ?? anyError.statusCode;
    if (typeof status === "number") {
      return status >= 500 && status < 600;
    }
  }
  return false;
}

/**
 * Extract error message from unknown error
 */
function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === "string") {
    return error;
  }
  if (typeof error === "object" && error !== null) {
    const anyError = error as Record<string, unknown>;
    if (typeof anyError.message === "string") {
      return anyError.message;
    }
    if (typeof anyError.error === "string") {
      return anyError.error;
    }
  }
  return "Unknown error occurred";
}
