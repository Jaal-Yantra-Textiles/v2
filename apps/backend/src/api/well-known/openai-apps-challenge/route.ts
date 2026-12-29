import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

/**
 * GET /.well-known/openai-apps-challenge
 *
 * OpenAI proves who owns the MCP host by reading back a token it shows in the
 * plugin submission form: the exact token, as plain text, nothing around it.
 * Set `OPENAI_APPS_CHALLENGE_TOKEN` for the submission. Unset means 404.
 *
 * Registered in src/api/middlewares.ts like the other /.well-known documents,
 * because the file router skips directories starting with ".".
 */
export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  const token = (process.env.OPENAI_APPS_CHALLENGE_TOKEN || "").trim()
  if (!token) {
    res.status(404).type("text/plain").send("Not found")
    return
  }
  res.status(200).type("text/plain").send(token)
}
