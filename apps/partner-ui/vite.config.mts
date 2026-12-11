import inject from "@medusajs/admin-vite-plugin"
import react from "@vitejs/plugin-react"
import { createRequire } from "node:module"
import { resolve as pathResolve } from "node:path"
import { defineConfig, loadEnv } from "vite"
import inspect from "vite-plugin-inspect"

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const require = createRequire(import.meta.url)
  const repoRoot = pathResolve(process.cwd(), "..", "..")

  const env = loadEnv(mode, process.cwd())

  const BASE = env.VITE_MEDUSA_BASE || "/"
  const BACKEND_URL = env.VITE_MEDUSA_BACKEND_URL || "http://localhost:9000"
  const STOREFRONT_URL =
    env.VITE_MEDUSA_STOREFRONT_URL || "http://localhost:8000"
  const AUTH_TYPE = env.VITE_MEDUSA_ADMIN_AUTH_TYPE || "session"
  const JWT_TOKEN_STORAGE_KEY =
    env.VITE_MEDUSA_ADMIN_JWT_TOKEN_STORAGE_KEY || null

  /**
   * Add this to your .env file to specify the project to load admin extensions from.
   */
  const MEDUSA_PROJECT = env.VITE_MEDUSA_PROJECT || null
  const sources = MEDUSA_PROJECT ? [MEDUSA_PROJECT] : []

  return {
    plugins: [
      inspect(),
      react(),
      inject({
        sources,
      }),
    ],
    resolve: {
      // Alias only exact module IDs. A plain string key ("react") also matches
      // subpath imports like "react/jsx-dev-runtime" and breaks Vite's resolution.
      alias: [
        { find: /^react$/, replacement: require.resolve("react") },
        { find: /^react-dom$/, replacement: require.resolve("react-dom") },
        // 🔴 @hookform/resolvers 3.x rethrows zod 4 errors, so every failed
        // form check was a dead button with no message. Our own resolver
        // stands in for it on this exact id — see src/lib/zod-resolver.ts.
        {
          find: /^@hookform\/resolvers\/zod$/,
          replacement: pathResolve(process.cwd(), "src/lib/zod-resolver.ts"),
        },
      ],
      dedupe: [
        "react",
        "react-dom",
        "@internationalized/date",
        "react-aria",
        "react-stately",
      ],
    },
    define: {
      __BASE__: JSON.stringify(BASE),
      __BACKEND_URL__: JSON.stringify(BACKEND_URL),
      __STOREFRONT_URL__: JSON.stringify(STOREFRONT_URL),
      __AUTH_TYPE__: JSON.stringify(AUTH_TYPE),
      __JWT_TOKEN_STORAGE_KEY__: JSON.stringify(JWT_TOKEN_STORAGE_KEY),
    },
    server: {
      open: true,
      fs: {
        allow: [repoRoot],
      },
    },
  }
})
