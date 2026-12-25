/**
 * Our own pgvector helper (#3068, Mastra removal slice 1).
 *
 * Replaces `PgVector` from `@mastra/pg` for the stores that are live. It runs
 * on Medusa's own database connection: no second pool, no warm-up scan of
 * every vector table at start.
 *
 * It keeps the tables Mastra already made, byte for byte:
 *
 *   "<index>" (id serial primary key, vector_id text not null,
 *              embedding vector(<dim>), metadata jsonb default '{}',
 *              namespace varchar(255) not null default 'default')
 *   unique ("namespace", "vector_id")
 *
 * - score = 1 - cosine distance. Higher is better, same as before.
 * - upsert conflicts on (namespace, vector_id) and replaces embedding and
 *   metadata.
 * - filters: a bare value, `$eq` and `$in` on top-level metadata keys. That
 *   is every filter this codebase ever passed.
 *
 * Search is an exact scan on purpose. Mastra built an ivfflat index on each
 * table while it was still empty, and never ordered by distance, so that
 * index was never used. Ordering by distance now would start using it with
 * one probe out of a hundred lists and silently drop most rows. These tables
 * hold hundreds of rows; an exact scan is both right and fast. A table this
 * helper creates gets no approximate index for the same reason.
 *
 * A table from before Mastra's namespace change (no `namespace` column) is
 * brought to the shape above on first use: the column and the unique index
 * are added if missing. Nothing is dropped. A search of an index whose table
 * does not exist yet answers an empty list.
 */
import type { MedusaContainer } from "@medusajs/framework"

/** The part of knex this helper uses. */
export type VectorConnection = {
  raw: (sql: string, bindings?: readonly unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>
}

export type VectorSource = MedusaContainer | VectorConnection | null | undefined

export type VectorFilterValue =
  | string
  | number
  | boolean
  | null
  | { $eq: string | number | boolean | null }
  | { $in: Array<string | number | boolean> }

export type VectorFilter = Record<string, VectorFilterValue>

export type VectorHit = {
  id: string
  score: number
  metadata: Record<string, any>
}

export type VectorRow = {
  id: string
  metadata: Record<string, any>
}

const NAMESPACE = "default"
const INDEX_NAME = /^[a-z_][a-z0-9_]{0,50}$/
const METADATA_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/
const UPSERT_CHUNK = 500
const MAX_DIMENSION = 16000 // pgvector's own limit for the `vector` type

/** Throws unless the name is a plain lowercase identifier. Returns it quoted. */
export function quoteIndexName(indexName: string): string {
  if (typeof indexName !== "string" || !INDEX_NAME.test(indexName)) {
    throw new Error(
      `Invalid vector index name ${JSON.stringify(indexName)}: use lowercase letters, digits and underscores (max 51).`
    )
  }
  return `"${indexName}"`
}

/** `[1,2,3]` for a `?::vector` binding. Throws on an empty or non-numeric vector. */
export function toVectorLiteral(vector: readonly number[]): string {
  if (!Array.isArray(vector) || vector.length === 0) {
    throw new Error("A vector must be a non-empty array of numbers.")
  }
  for (const n of vector) {
    if (typeof n !== "number" || !Number.isFinite(n)) {
      throw new Error("A vector may only hold finite numbers.")
    }
  }
  return `[${vector.join(",")}]`
}

/**
 * Metadata filter → SQL fragment and bindings (knex `?` placeholders).
 * Values are always bound; only a validated key is written into the SQL.
 */
export function compileVectorFilter(filter?: VectorFilter | null): { sql: string; bindings: unknown[] } {
  const parts: string[] = []
  const bindings: unknown[] = []
  for (const [key, raw] of Object.entries(filter ?? {})) {
    if (!METADATA_KEY.test(key)) {
      throw new Error(`Unsupported metadata filter key ${JSON.stringify(key)}.`)
    }
    const column = `metadata->>'${key}'`
    const isOperator = raw !== null && typeof raw === "object" && !Array.isArray(raw)
    if (!isOperator) {
      if (raw === null) parts.push(`${column} IS NULL`)
      else {
        parts.push(`${column} = ?`)
        bindings.push(String(raw))
      }
      continue
    }
    const operators = Object.keys(raw as object)
    if (operators.length !== 1 || (operators[0] !== "$eq" && operators[0] !== "$in")) {
      throw new Error(`Unsupported metadata filter on ${JSON.stringify(key)}: only $eq and $in are supported.`)
    }
    if (operators[0] === "$eq") {
      const value = (raw as { $eq: unknown }).$eq
      if (value === null || value === undefined) parts.push(`${column} IS NULL`)
      else {
        parts.push(`${column} = ?`)
        bindings.push(String(value))
      }
      continue
    }
    const values = (raw as { $in: unknown }).$in
    if (!Array.isArray(values)) {
      throw new Error(`$in on ${JSON.stringify(key)} needs an array.`)
    }
    if (values.length === 0) {
      parts.push("FALSE")
      continue
    }
    parts.push(`${column} IN (${values.map(() => "?").join(", ")})`)
    bindings.push(...values.map((v) => String(v)))
  }
  return { sql: parts.join(" AND "), bindings }
}

/** A container, a knex connection, or nothing (then Medusa's global container). */
export function resolveVectorConnection(source?: VectorSource): VectorConnection {
  if (source && typeof (source as VectorConnection).raw === "function") {
    return source as VectorConnection
  }
  // Loaded here, not at the top: a unit test of the pure functions above
  // should not have to load the framework.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { ContainerRegistrationKeys } = require("@medusajs/framework/utils")
  const container: MedusaContainer | undefined =
    source && typeof (source as MedusaContainer).resolve === "function"
      ? (source as MedusaContainer)
      : // eslint-disable-next-line @typescript-eslint/no-var-requires
        require("@medusajs/framework").container
  const connection = container?.resolve?.(ContainerRegistrationKeys.PG_CONNECTION) as
    | VectorConnection
    | undefined
  if (!connection || typeof connection.raw !== "function") {
    throw new Error("No database connection for the vector store: Medusa has not started in this process.")
  }
  return connection
}

const ensured = new Set<string>()

export function __resetEnsuredVectorIndexes() {
  ensured.clear()
}

export async function vectorIndexExists(indexName: string, source?: VectorSource): Promise<boolean> {
  quoteIndexName(indexName)
  const db = resolveVectorConnection(source)
  const { rows } = await db.raw("SELECT to_regclass(?) IS NOT NULL AS found", [`"${indexName}"`])
  return rows?.[0]?.found === true
}

/**
 * Bring an existing table to the current shape, once per process: add the
 * `namespace` column and the unique index only when they are missing, so a
 * table that is already current is never altered. Returns false when the
 * table does not exist.
 */
async function prepareExistingIndex(indexName: string, db: VectorConnection): Promise<boolean> {
  const table = quoteIndexName(indexName)
  if (ensured.has(indexName)) return true
  if (!(await vectorIndexExists(indexName, db))) return false

  const column = await db.raw(
    `SELECT 1 FROM pg_attribute
     WHERE attrelid = to_regclass(?) AND attname = 'namespace' AND NOT attisdropped`,
    [table]
  )
  if (!column.rows?.length) {
    await db.raw(
      `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS namespace VARCHAR(255) NOT NULL DEFAULT '${NAMESPACE}'`
    )
  }
  const unique = await db.raw(
    `SELECT 1 FROM pg_index i
     WHERE i.indrelid = to_regclass(?) AND i.indisunique
       AND (SELECT array_agg(a.attname::text ORDER BY k.ord)
            FROM unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord)
            JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum)
           = ARRAY['namespace', 'vector_id']`,
    [table]
  )
  if (!unique.rows?.length) {
    await db.raw(
      `CREATE UNIQUE INDEX IF NOT EXISTS "${indexName}_namespace_vector_id_idx" ON ${table} (namespace, vector_id)`
    )
  }
  ensured.add(indexName)
  return true
}

/**
 * Make sure the table for an index exists in the shape above. Safe to call
 * before every write: it asks the database once per process and index.
 */
export async function ensureVectorIndex(
  indexName: string,
  dimension: number,
  source?: VectorSource
): Promise<void> {
  const table = quoteIndexName(indexName)
  if (ensured.has(indexName)) return
  if (!Number.isInteger(dimension) || dimension <= 0 || dimension > MAX_DIMENSION) {
    throw new Error(`Invalid embedding dimension ${dimension} for vector index ${indexName}.`)
  }
  const db = resolveVectorConnection(source)
  if (await prepareExistingIndex(indexName, db)) return

  try {
    await db.raw("CREATE EXTENSION IF NOT EXISTS vector")
  } catch {
    // No right to create extensions here: fine if it is already installed.
    // If it is not, the CREATE TABLE below says so.
  }
  await db.raw(
    `CREATE TABLE IF NOT EXISTS ${table} (
       id SERIAL PRIMARY KEY,
       vector_id TEXT NOT NULL,
       embedding vector(${dimension}),
       metadata JSONB DEFAULT '{}'::jsonb,
       namespace VARCHAR(255) NOT NULL DEFAULT '${NAMESPACE}'
     )`
  )
  await db.raw(
    `CREATE UNIQUE INDEX IF NOT EXISTS "${indexName}_namespace_vector_id_idx" ON ${table} (namespace, vector_id)`
  )
  ensured.add(indexName)
}

export type UpsertVectorsInput = {
  indexName: string
  vectors: number[][]
  ids: string[]
  metadata?: Array<Record<string, any> | null | undefined>
}

/** Insert or replace by id. Returns how many rows were written. */
export async function upsertVectors(input: UpsertVectorsInput, source?: VectorSource): Promise<number> {
  const table = quoteIndexName(input.indexName)
  const { vectors, ids, metadata } = input
  if (!Array.isArray(vectors) || !Array.isArray(ids) || vectors.length !== ids.length) {
    throw new Error("upsertVectors needs one id per vector.")
  }
  if (metadata && metadata.length !== vectors.length) {
    throw new Error("upsertVectors needs one metadata entry per vector.")
  }
  if (!vectors.length) return 0

  // The last entry for an id wins, as a second write of the same id would.
  const byId = new Map<string, { vector: string; metadata: string }>()
  for (let i = 0; i < vectors.length; i++) {
    const id = ids[i]
    if (typeof id !== "string" || !id) throw new Error("Every vector needs a non-empty string id.")
    byId.set(id, {
      vector: toVectorLiteral(vectors[i]),
      metadata: JSON.stringify(metadata?.[i] ?? {}),
    })
  }

  const db = resolveVectorConnection(source)
  if (!(await prepareExistingIndex(input.indexName, db))) {
    throw new Error(`Vector index ${input.indexName} does not exist: call ensureVectorIndex first.`)
  }
  const rows = [...byId.entries()]
  for (let start = 0; start < rows.length; start += UPSERT_CHUNK) {
    const chunk = rows.slice(start, start + UPSERT_CHUNK)
    const bindings: unknown[] = []
    for (const [id, row] of chunk) bindings.push(id, row.vector, row.metadata, NAMESPACE)
    await db.raw(
      `INSERT INTO ${table} (vector_id, embedding, metadata, namespace)
       VALUES ${chunk.map(() => "(?, ?::vector, ?::jsonb, ?)").join(", ")}
       ON CONFLICT (namespace, vector_id)
       DO UPDATE SET embedding = EXCLUDED.embedding, metadata = EXCLUDED.metadata`,
      bindings
    )
  }
  return rows.length
}

export type QueryVectorsInput = {
  indexName: string
  queryVector: number[]
  topK?: number
  filter?: VectorFilter | null
  /** Keep only hits scoring above this. Default: no floor. */
  minScore?: number
}

/** Nearest rows by cosine similarity, best first. */
export async function queryVectors(input: QueryVectorsInput, source?: VectorSource): Promise<VectorHit[]> {
  const table = quoteIndexName(input.indexName)
  const vector = toVectorLiteral(input.queryVector)
  const topK = Number.isInteger(input.topK) && (input.topK as number) > 0 ? (input.topK as number) : 10
  // Mastra always applied `score > -1`, which dropped an exactly opposite
  // vector for no reason. A floor applies only when the caller asks for one.
  const hasFloor = typeof input.minScore === "number" && Number.isFinite(input.minScore)
  const filter = compileVectorFilter(input.filter)

  const db = resolveVectorConnection(source)
  if (!(await prepareExistingIndex(input.indexName, db))) return []
  const { rows } = await db.raw(
    `WITH scored AS (
       SELECT vector_id AS id, 1 - (embedding <=> ?::vector) AS score, metadata
       FROM ${table}
       WHERE namespace = ? AND embedding IS NOT NULL${filter.sql ? ` AND (${filter.sql})` : ""}
     )
     SELECT id, score, metadata FROM scored
     ${hasFloor ? "WHERE score > ?" : ""}
     ORDER BY score DESC, id ASC
     LIMIT ?`,
    [vector, NAMESPACE, ...filter.bindings, ...(hasFloor ? [input.minScore] : []), topK]
  )
  return (rows ?? []).map((row) => ({
    id: String(row.id),
    score: Number(row.score),
    metadata: row.metadata ?? {},
  }))
}

/** Rows for these ids, with their metadata. No vector needed. */
export async function getVectorsByIds(
  indexName: string,
  ids: readonly string[],
  source?: VectorSource
): Promise<VectorRow[]> {
  const table = quoteIndexName(indexName)
  const wanted = [...new Set((ids ?? []).filter((id) => typeof id === "string" && id))]
  if (!wanted.length) return []
  const db = resolveVectorConnection(source)
  if (!(await prepareExistingIndex(indexName, db))) return []
  const out: VectorRow[] = []
  for (let start = 0; start < wanted.length; start += 1000) {
    const chunk = wanted.slice(start, start + 1000)
    const { rows } = await db.raw(
      `SELECT vector_id AS id, metadata FROM ${table}
       WHERE namespace = ? AND vector_id IN (${chunk.map(() => "?").join(", ")})`,
      [NAMESPACE, ...chunk]
    )
    for (const row of rows ?? []) out.push({ id: String(row.id), metadata: row.metadata ?? {} })
  }
  return out
}

/** Delete these ids. Returns how many rows went. */
export async function deleteVectorsByIds(
  indexName: string,
  ids: readonly string[],
  source?: VectorSource
): Promise<number> {
  const table = quoteIndexName(indexName)
  const wanted = [...new Set((ids ?? []).filter((id) => typeof id === "string" && id))]
  if (!wanted.length) return 0
  const db = resolveVectorConnection(source)
  if (!(await prepareExistingIndex(indexName, db))) return 0
  let deleted = 0
  for (let start = 0; start < wanted.length; start += 1000) {
    const chunk = wanted.slice(start, start + 1000)
    const { rows } = await db.raw(
      `DELETE FROM ${table}
       WHERE namespace = ? AND vector_id IN (${chunk.map(() => "?").join(", ")})
       RETURNING vector_id`,
      [NAMESPACE, ...chunk]
    )
    deleted += rows?.length ?? 0
  }
  return deleted
}
