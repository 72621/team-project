import test from 'node:test'
import assert from 'node:assert/strict'
import { demoProject, minimalDemo } from '../audit/phase3/demo.js'
import { execute, init } from '../audit/run.js'
import * as engine from '../audit/engine.js'
import * as scorer from '../audit/score.js'
const run = (p) => execute(p.audit2, { engine, scorer })

test('云海最小包：原文变更重新解析，不污染新项目', async () => {
  const docs = minimalDemo()
  const first = demoProject()
  const r = await run(first)
  assert.equal(r.scores[0].value, 6)
  for (const s of [
    '响应时间 负偏离',
    '恢复时间 负偏离',
    '口径冲突',
    '已过期',
    '200mbps',
    '800mbps',
  ])
    assert.ok(
      r.items.some((i) => i.reason.includes(s)),
      s
    )
  const row = docs[0].rows.find((r) => r.page === 2)
  assert.ok(row.boxes[0].w > 0)
  row.text = row.text.replace('30分钟', '90分钟')
  const next = demoProject(docs)
  assert.notEqual(first.id, next.id)
  assert.ok(
    (await run(next)).items.some((i) => i.status === '符合要求' && i.reason.includes('90分钟'))
  )
  assert.deepEqual(init({}).docs, [])
  assert.ok(first.tender.includes('30分钟'))
})
