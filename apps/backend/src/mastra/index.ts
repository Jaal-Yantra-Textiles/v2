// @ts-nocheck - Ignore all TypeScript errors in this file
import { Mastra } from "@mastra/core/mastra";
import { PostgresStore } from "@mastra/pg";
import { sharedStorage } from "./memory";
import {
    seoAgent,
    designAgent,
    modelAgent,
    productDescriptionAgent,
    visualFlowCodegenAgent,
    imageExtractionAgent,
    generalChatAgent,
} from "./agents";
import { textileExtractionAgent } from "./agents/textileExtractionAgent";

const mastraDisabled = process.env.MASTRA_DISABLED === "true"
const mastraConnectionString = mastraDisabled ? undefined : (process.env.MASTRA_DATABASE_URL || process.env.DATABASE_URL)
// See mastra/memory.ts — Mastra's pools are separate from Medusa's and
// default to 10 each, which does not fit on a small Postgres.
const mastraPoolMax = Number(process.env.MASTRA_PG_POOL_MAX) || undefined

export const mastra = new Mastra({
    agents: {
        "seo-agent": seoAgent,
        "design-agent": designAgent,
        "model-agent": modelAgent,
        "ProductDescriptionAgent": productDescriptionAgent,
        "visual-flow-codegen-agent": visualFlowCodegenAgent,
        "image-extraction-agent": imageExtractionAgent,
        "general-chat-agent": generalChatAgent,
        "textile-extraction-agent": textileExtractionAgent,
    },
    // No `workflows` any more: all ten moved to Medusa workflows under
    // src/workflows/ai (#2781, PR 1/4). Agents, memory and storage follow.
    ...(sharedStorage
        ? { storage: sharedStorage }
        : (mastraConnectionString
            ? { storage: new PostgresStore({ id: "mastra-storage", connectionString: mastraConnectionString, ...(mastraPoolMax ? { max: mastraPoolMax } : {}) }) }
            : {})),
    // No `observability` here. Mastra 1.x only accepts an `Observability`
    // instance; the old `{ default: { enabled: true } }` object was rejected
    // at every boot ("Observability configuration error"), so tracing was
    // already off. To turn it on, pass
    //   new Observability({ configs: { default: { serviceName: "jyt",
    //     exporters: [new DefaultExporter()] } } })
    // from @mastra/observability — DefaultExporter writes every AI span into
    // Postgres, so weigh the load on the box first.
})

export const mastraStorageInit: Promise<boolean> = (async () => {
    try {
        const storage = mastra.getStorage?.()
        return Boolean(storage)
    } catch {
        return false
    }
})()