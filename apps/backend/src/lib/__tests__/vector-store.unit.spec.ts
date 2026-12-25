/**
 * `lib/vector-store` (#3068).
 *
 * Two parts:
 *  - pure checks (names, vectors, filters): always run.
 *  - checks against a real pgvector database: run only when
 *    VECTOR_TEST_DATABASE_URL is set. CI's Postgres has no pgvector, so there
 *    they are reported as SKIPPED, not passed. Locally:
 *
 *      docker run -d --name jyt-test-pg -e POSTGRES_HOST_AUTH_METHOD=trust \
 *        -p 5433:5432 pgvector/pgvector:pg17
 *      VECTOR_TEST_DATABASE_URL=postgres://postgres@localhost:5433/postgres \
 *        TEST_TYPE=unit npx jest src/lib/__tests__/vector-store.unit.spec.ts
 *      docker rm -f jyt-test-pg
 */
import {
  __resetEnsuredVectorIndexes,
  compileVectorFilter,
  deleteVectorsByIds,
  ensureVectorIndex,
  getVectorsByIds,
  queryVectors,
  quoteIndexName,
  toVectorLiteral,
  upsertVectors,
  vectorIndexExists,
} from "../vector-store"

describe("vector-store: names, vectors and filters", () => {
  it("quotes a plain lowercase name and refuses anything else", () => {
    expect(quoteIndexName("product_search_v1")).toBe('"product_search_v1"')
    for (const bad of ['a"; DROP TABLE x; --', "Has_Upper", "with space", "1starts_with_digit", "", "a-b", "x".repeat(60)]) {
      expect(() => quoteIndexName(bad)).toThrow(/Invalid vector index name/)
    }
  })

  it("writes a vector literal and refuses empty or non-finite vectors", () => {
    expect(toVectorLiteral([1, 0.5, -2])).toBe("[1,0.5,-2]")
    expect(() => toVectorLiteral([])).toThrow()
    expect(() => toVectorLiteral([1, NaN])).toThrow()
    expect(() => toVectorLiteral([1, "2" as any])).toThrow()
  })

  it("binds every filter value and never writes one into the SQL", () => {
    expect(compileVectorFilter(undefined)).toEqual({ sql: "", bindings: [] })
    expect(compileVectorFilter({ thread_id: "t'1" })).toEqual({
      sql: "metadata->>'thread_id' = ?",
      bindings: ["t'1"],
    })
    expect(compileVectorFilter({ a: { $eq: 5 }, b: { $in: ["x", "y"] } })).toEqual({
      sql: "metadata->>'a' = ? AND metadata->>'b' IN (?, ?)",
      bindings: ["5", "x", "y"],
    })
    expect(compileVectorFilter({ a: null }).sql).toBe("metadata->>'a' IS NULL")
    expect(compileVectorFilter({ a: { $in: [] } }).sql).toBe("FALSE")
  })

  it("refuses an operator or key it does not support", () => {
    expect(() => compileVectorFilter({ a: { $gt: 1 } as any })).toThrow(/only \$eq and \$in/)
    expect(() => compileVectorFilter({ "a'; --": "x" })).toThrow(/Unsupported metadata filter key/)
    expect(() => compileVectorFilter({ "a.b": "x" })).toThrow(/Unsupported metadata filter key/)
  })
})

const DB_URL = process.env.VECTOR_TEST_DATABASE_URL
const describeDb = DB_URL ? describe : describe.skip

describeDb("vector-store: against a real pgvector database", () => {
  let db: any
  // Fresh names every run, so the spec never has to remove a table. Point it
  // at a throwaway database: the tables it makes are left behind.
  const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`
  const name = (base: string) => `${base}_${run}`

  beforeAll(async () => {
    // The same factory Medusa uses for its own connection (knex underneath).
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createPgConnection } = require("@medusajs/framework/utils")
    db = createPgConnection({ clientUrl: DB_URL, pool: { min: 0, max: 2 } })
    await db.raw("CREATE EXTENSION IF NOT EXISTS vector")
  })

  afterAll(async () => {
    await db.destroy()
  })

  beforeEach(() => __resetEnsuredVectorIndexes())

  const columns = async (table: string): Promise<string[]> =>
    (
      await db.raw(
        "SELECT column_name FROM information_schema.columns WHERE table_name = ? ORDER BY ordinal_position",
        [table]
      )
    ).rows.map((r: any) => r.column_name)

  it("creates a table in Mastra's shape, then upserts, searches, reads and deletes", async () => {
    const index = name("vs_spec_new")
    expect(await vectorIndexExists(index, db)).toBe(false)
    expect(await queryVectors({ indexName: index, queryVector: [1, 0, 0] }, db)).toEqual([])

    await ensureVectorIndex(index, 3, db)
    expect(await vectorIndexExists(index, db)).toBe(true)
    expect(await columns(index)).toEqual(["id", "vector_id", "embedding", "metadata", "namespace"])

    const written = await upsertVectors(
      {
        indexName: index,
        vectors: [
          [1, 0, 0],
          [0.9, 0.1, 0],
          [0, 1, 0],
          [-1, 0, 0],
        ],
        ids: ["a", "b", "c", "d"],
        metadata: [
          { kind: "shirt", shop: "s1" },
          { kind: "shirt", shop: "s2" },
          { kind: "saree", shop: "s1" },
          { kind: "saree", shop: "s3" },
        ],
      },
      db
    )
    expect(written).toBe(4)

    // Best first; score is 1 - cosine distance.
    const hits = await queryVectors({ indexName: index, queryVector: [1, 0, 0], topK: 10 }, db)
    expect(hits.map((h) => h.id)).toEqual(["a", "b", "c", "d"])
    expect(hits[0].score).toBeCloseTo(1, 6)
    expect(hits[2].score).toBeCloseTo(0, 6)
    expect(hits[3].score).toBeCloseTo(-1, 6)
    expect(hits[0].metadata).toEqual({ kind: "shirt", shop: "s1" })

    expect((await queryVectors({ indexName: index, queryVector: [1, 0, 0], topK: 2 }, db)).map((h) => h.id)).toEqual(["a", "b"])
    expect((await queryVectors({ indexName: index, queryVector: [1, 0, 0], minScore: 0.5 }, db)).map((h) => h.id)).toEqual(["a", "b"])

    // Filters.
    const bare = await queryVectors({ indexName: index, queryVector: [1, 0, 0], filter: { kind: "saree" } }, db)
    expect(bare.map((h) => h.id)).toEqual(["c", "d"])
    const eq = await queryVectors({ indexName: index, queryVector: [1, 0, 0], filter: { shop: { $eq: "s1" } } }, db)
    expect(eq.map((h) => h.id)).toEqual(["a", "c"])
    const within = await queryVectors(
      { indexName: index, queryVector: [1, 0, 0], filter: { shop: { $in: ["s2", "s3"] }, kind: "shirt" } },
      db
    )
    expect(within.map((h) => h.id)).toEqual(["b"])
    expect(await queryVectors({ indexName: index, queryVector: [1, 0, 0], filter: { shop: { $in: [] } } }, db)).toEqual([])

    // An upsert of the same id replaces the row, it does not add one.
    await upsertVectors({ indexName: index, vectors: [[0, 0, 1]], ids: ["a"], metadata: [{ kind: "kurta" }] }, db)
    const count = await db.raw(`SELECT count(*)::int AS n FROM "${index}"`)
    expect(count.rows[0].n).toBe(4)

    const byId = await getVectorsByIds(index, ["a", "c", "nope"], db)
    expect(byId.sort((x, y) => x.id.localeCompare(y.id))).toEqual([
      { id: "a", metadata: { kind: "kurta" } },
      { id: "c", metadata: { kind: "saree", shop: "s1" } },
    ])

    expect(await deleteVectorsByIds(index, ["a", "nope"], db)).toBe(1)
    expect(await getVectorsByIds(index, ["a"], db)).toEqual([])
    expect((await db.raw(`SELECT count(*)::int AS n FROM "${index}"`)).rows[0].n).toBe(3)
  })

  it("reads and writes a table from before Mastra's namespace change, without losing rows", async () => {
    const index = name("vs_spec_old_shape")
    await db.raw(
      `CREATE TABLE "${index}" (id SERIAL PRIMARY KEY, vector_id TEXT UNIQUE NOT NULL,
         embedding vector(3), metadata JSONB DEFAULT '{}'::jsonb)`
    )
    await db.raw(
      `INSERT INTO "${index}" (vector_id, embedding, metadata) VALUES
         ('product:1', '[1,0,0]', '{"text_hash":"h1"}'), ('product:2', '[0,1,0]', '{"text_hash":"h2"}')`
    )

    // A read comes first in real life (search before any re-index).
    const hits = await queryVectors({ indexName: index, queryVector: [1, 0, 0] }, db)
    expect(hits.map((h) => h.id)).toEqual(["product:1", "product:2"])
    expect(await columns(index)).toContain("namespace")

    expect(await getVectorsByIds(index, ["product:2"], db)).toEqual([
      { id: "product:2", metadata: { text_hash: "h2" } },
    ])

    await ensureVectorIndex(index, 3, db)
    await upsertVectors(
      { indexName: index, vectors: [[0, 0, 1], [1, 1, 0]], ids: ["product:1", "product:3"], metadata: [{ text_hash: "h1b" }, { text_hash: "h3" }] },
      db
    )
    const rows = await db.raw(`SELECT vector_id, namespace, metadata->>'text_hash' AS h FROM "${index}" ORDER BY vector_id`)
    expect(rows.rows).toEqual([
      { vector_id: "product:1", namespace: "default", h: "h1b" },
      { vector_id: "product:2", namespace: "default", h: "h2" },
      { vector_id: "product:3", namespace: "default", h: "h3" },
    ])
  })

  it("leaves a table in Mastra's current shape alone and uses it as it is", async () => {
    const index = name("vs_spec_current_shape")
    await db.raw(
      `CREATE TABLE "${index}" (id SERIAL PRIMARY KEY, vector_id TEXT NOT NULL, embedding vector(3),
         metadata JSONB DEFAULT '{}'::jsonb, namespace VARCHAR(255) NOT NULL DEFAULT 'default')`
    )
    await db.raw(`CREATE UNIQUE INDEX "${index}_namespace_vector_id_idx" ON "${index}" (namespace, vector_id)`)
    // The approximate index Mastra builds on an empty table. Search must not
    // go through it: with one probe it would return a fraction of the rows.
    await db.raw(`CREATE INDEX "${index}_vector_idx" ON "${index}" USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100)`)

    const ids = Array.from({ length: 300 }, (_, i) => `admin_endpoint:GET:/admin/x/${i}`)
    const vectors = ids.map((_, i) => [Math.cos(i / 50), Math.sin(i / 50), (i % 7) / 10])
    await ensureVectorIndex(index, 3, db)
    await upsertVectors({ indexName: index, vectors, ids, metadata: ids.map((id, i) => ({ path: id, n: i })) }, db)

    const indexes = await db.raw("SELECT indexname FROM pg_indexes WHERE tablename = ? ORDER BY indexname", [index])
    expect(indexes.rows.map((r: any) => r.indexname)).toEqual([
      `${index}_namespace_vector_id_idx`,
      `${index}_pkey`,
      `${index}_vector_idx`,
    ])

    // Exact: every one of the 300 rows comes back, best first.
    const all = await queryVectors({ indexName: index, queryVector: [1, 0, 0], topK: 1000 }, db)
    expect(all).toHaveLength(300)
    for (let i = 1; i < all.length; i++) expect(all[i - 1].score).toBeGreaterThanOrEqual(all[i].score)

    // Same answer as a brute-force ranking done in SQL without any index.
    const truth = await db.raw(
      `SELECT vector_id FROM "${index}" ORDER BY 1 - (embedding <=> '[1,0,0]'::vector) DESC, vector_id ASC LIMIT 5`
    )
    expect(all.slice(0, 5).map((h) => h.id)).toEqual(truth.rows.map((r: any) => r.vector_id))
  })

  it("refuses to write to an index that does not exist, and a bad name everywhere", async () => {
    const missing = name("vs_spec_missing")
    await expect(upsertVectors({ indexName: missing, vectors: [[1, 0, 0]], ids: ["a"] }, db)).rejects.toThrow(
      /does not exist/
    )
    await expect(queryVectors({ indexName: 'x"; DROP TABLE vs_spec_new; --', queryVector: [1] }, db)).rejects.toThrow(
      /Invalid vector index name/
    )
    await expect(ensureVectorIndex("Bad Name", 3, db)).rejects.toThrow(/Invalid vector index name/)
    await expect(getVectorsByIds("Bad Name", ["a"], db)).rejects.toThrow(/Invalid vector index name/)
    await expect(deleteVectorsByIds("Bad Name", ["a"], db)).rejects.toThrow(/Invalid vector index name/)
    await expect(upsertVectors({ indexName: missing, vectors: [[1, 0]], ids: [] }, db)).rejects.toThrow(
      /one id per vector/
    )
  })
})
