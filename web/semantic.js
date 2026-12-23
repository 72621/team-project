import { InferenceSession, Tensor, env } from 'onnxruntime-web/wasm'
env.wasm.numThreads = 1
env.wasm.wasmPaths = new URL('/', location.href).href
let pending
async function setup() {
  const [model, vocab] = await Promise.all([
    InferenceSession.create('/bge.onnx', { executionProviders: ['wasm'] }),
    fetch('/vocab.json').then((r) => r.json()),
  ])
  function pieces(s) {
    const tokens = [101]
    for (let part of s
      .normalize('NFKC')
      .toLowerCase()
      .match(/[a-z0-9]+|[^\s]/gu) || []) {
      let i = 0
      while (i < part.length && tokens.length < 167) {
        let j = part.length
        let id
        while (j > i && (id = vocab[(i ? '##' : '') + part.slice(i, j)]) === undefined) j--
        tokens.push(typeof id === 'number' ? id : 100)
        i = j > i ? j : i + 1
      }
      if (tokens.length >= 167) break
    }
    return [...tokens, 102]
  }
  return async (s) => {
    const t = pieces(s.slice(0, 300)),
      n = t.length
    const make = (a) => new Tensor('int64', BigInt64Array.from(a, BigInt), [1, n])
    const result = await model.run({
      input_ids: make(t),
      attention_mask: make(t.map(() => 1)),
      token_type_ids: make(t.map(() => 0)),
    })
    const out = result[model.outputNames[0]],
      v = out.data.slice(0, out.dims.at(-1)),
      norm = Math.hypot(...v) || 1
    for (const z of Object.values(result)) z.dispose()
    return v.map((x) => x / norm)
  }
}
export async function embeddings(docs) {
  const encode = await (pending ??= setup())
  for (let d of docs) d.vector = await encode(d.text)
}
