/** A stand-in for api.anthropic.com: records every request, streams a scripted reply. */
export type FakeStep =
  | {
      say?: string
      call?: { name: string; input: any } | { name: string; input: any }[]
      stop?: string
      usage?: { input?: number; read?: number; write?: number; output?: number }
      /** Break the stream after the words: an SSE error, or silence. */
      then?: "error" | "hang"
    }
  | { status: number; type?: string; message: string }
  | "hang"

const sse = (type: string, data: any) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`

export function fakeClaude(steps: FakeStep[] | ((body: any, n: number) => FakeStep)) {
  const requests: { raw: string; body: any; headers: Record<string, string> }[] = []
  const fetchImpl = (async (_url: any, init: any) => {
    const raw = String(init.body)
    const body = JSON.parse(raw)
    const n = requests.length
    requests.push({ raw, body, headers: Object.fromEntries(new Headers(init.headers).entries()) })
    const step = typeof steps === "function" ? steps(body, n) : steps[n]
    if (step === undefined) throw new Error(`no scripted reply for request ${n + 1}`)
    const aborted = () =>
      new Promise<never>((_, reject) => {
        const stop = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))
        if (init.signal?.aborted) stop()
        init.signal?.addEventListener("abort", stop)
      })
    if (step === "hang") return aborted()
    if ("status" in step) {
      return new Response(
        JSON.stringify({ type: "error", error: { type: step.type ?? "error", message: step.message } }),
        { status: step.status, headers: { "content-type": "application/json" } }
      )
    }
    const u = { input: 100, read: 0, write: 0, output: 20, ...step.usage }
    const calls = step.call ? (Array.isArray(step.call) ? step.call : [step.call]) : []
    const out: string[] = [
      sse("message_start", {
        message: {
          id: `msg_${n}`, type: "message", role: "assistant", model: body.model, content: [],
          stop_reason: null, stop_sequence: null,
          usage: { input_tokens: u.input, cache_read_input_tokens: u.read, cache_creation_input_tokens: u.write, output_tokens: 1 },
        },
      }),
      sse("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }),
      sse("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: `sig-${n}` } }),
      sse("content_block_stop", { index: 0 }),
    ]
    let index = 1
    if (step.say) {
      out.push(
        sse("content_block_start", { index, content_block: { type: "text", text: "" } }),
        sse("content_block_delta", { index, delta: { type: "text_delta", text: step.say } }),
        ...(step.then ? [] : [sse("content_block_stop", { index })])
      )
      index++
    }
    if (step.then === "error") {
      out.push(sse("error", { error: { type: "overloaded_error", message: "Overloaded sk-ant-secret" } }))
    } else if (!step.then) {
      calls.forEach((c, i) => {
        out.push(
          sse("content_block_start", { index, content_block: { type: "tool_use", id: `toolu_${n}_${i}`, name: c.name, input: {} } }),
          sse("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(c.input) } }),
          sse("content_block_stop", { index })
        )
        index++
      })
      out.push(
        sse("message_delta", {
          delta: { stop_reason: step.stop ?? (calls.length ? "tool_use" : "end_turn"), stop_sequence: null },
          usage: { output_tokens: u.output },
        }),
        sse("message_stop", {})
      )
    }
    const text = new TextEncoder()
    const hang = step.then === "hang"
    return new Response(
      new ReadableStream({
        start(controller) {
          out.forEach((c) => controller.enqueue(text.encode(c)))
          if (!hang) return controller.close()
          init.signal?.addEventListener("abort", () =>
            controller.error(Object.assign(new Error("aborted"), { name: "AbortError" }))
          )
        },
      }),
      { status: 200, headers: { "content-type": "text/event-stream" } }
    )
  }) as unknown as typeof fetch
  return { fetchImpl, requests }
}
