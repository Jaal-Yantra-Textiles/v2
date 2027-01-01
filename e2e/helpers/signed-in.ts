import type { APIRequestContext, Page } from "@playwright/test"

export const BACKEND = process.env.E2E_BACKEND_URL || "http://localhost:9000"
export const PARTNER_UI = process.env.PARTNER_UI_URL || "http://localhost:5173"

export type Login = { id: string; email: string; password: string }

/** The API as one signed-in person. A refusal throws with the server's own words. */
export const signedIn = async (request: APIRequestContext, actor: "user" | "partner", who: { email: string; password: string }) => {
  const call = async (method: "GET" | "POST", url: string, data?: unknown, headers = {}) => {
    const res = await request.fetch(`${BACKEND}${url}`, { method, data, headers })
    if (!res.ok()) throw new Error(`${method} ${url}: ${res.status()} ${await res.text()}`)
    return res.json()
  }
  const { token } = await call("POST", `/auth/${actor}/emailpass`, { email: who.email, password: who.password })
  const headers = { Authorization: `Bearer ${token}` }
  return {
    post: (url: string, data: unknown = {}) => call("POST", url, data, headers),
    get: (url: string) => call("GET", url, undefined, headers),
  }
}
export type Api = Awaited<ReturnType<typeof signedIn>>

/** Through the portal's own sign-in form. */
export const signInToPortal = async (page: Page, who: Login) => {
  await page.goto(`${PARTNER_UI}/login`, { waitUntil: "networkidle" })
  await page.locator('input[name="email"]').fill(who.email)
  await page.locator('input[name="password"]').fill(who.password)
  await page.locator('button[type="submit"]').click()
  await page.waitForFunction(() => !!localStorage.getItem("partner_ui_auth_token"), undefined, { timeout: 30_000 })
}

/** Ask until it is so. The server finishes some things a moment after it answers. */
export const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, what: string): Promise<T> => {
  let last: T | undefined
  for (let i = 0; i < 120; i++) {
    last = await read()
    if (ok(last)) return last
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`never happened: ${what}. Last read: ${JSON.stringify(last)?.slice(0, 600)}`)
}
