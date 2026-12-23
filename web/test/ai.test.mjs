import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blocks, review, signature, initialAI, invalidate, addAI } from '../audit/ai.js'
import { init, execute, documentOf } from '../audit/run.js'
import { projectRules } from '../audit/coverage.js'
import * as engine from '../audit/engine.js'
import * as scorer from '../audit/score.js'
import { tables } from '../audit/tables.js'
function sample() {
  const state = init({ tender: '质保期至少3年', bid: '质保期2年' })
  state.rules = projectRules(state.docs[0].rows)
  const ai = (state.ai = initialAI())
  ai.job = { mode: 'builtin', signature: signature(state.docs), state: 'done' }
  ai.drafts.push({
    id: 'T1',
    name: '保修核验',
    quote: '质保期至少3年',
    sourceId: 'T1',
    conditions: ['质保≥3年'],
    logic: 'AND',
    formula: { kind: '不计分' },
    confirmed: true,
  })
  ai.results.push({
    inputId: 'T1',
    candidates: ['B1'],
    decision: { status: '符合要求', evidenceIds: ['B1'], reason: '待对照' },
    history: [],
  })
  return state
}
test('900 字分块不截断，保留章节和表头', () => {
  const r = documentOf('招标文件', '测'.repeat(2345))
  r.rows[0].headers = ['参数']
  const { tender } = blocks([r])
  assert.equal(tender.length, 3)
  assert.equal(tender.map((x) => x.text).join(''), r.rows[0].text)
  assert.deepEqual(tender[2].headers, ['参数'])
})
test('AI 不能覆盖原确定性负偏离，缺人工复核的通过降级', async () => {
  const a = sample()
  const run = await execute(a, { engine, scorer })
  assert.ok(run.items.some((x) => !x.ai && x.status === '不符合要求'))
  assert.equal(run.items.find((x) => x.ai).status, '待人工确认')
  const item = a.ai.results[0]
  item.review = review(item, '不符合要求', '已对照原文', ['B1'])
  const next = await execute(a, { engine, scorer })
  a.runs.push(next)
  assert.ok(next.items.some((x) => x.ai && x.reason === '已对照原文'))
  assert.ok(tables({ audit2: a }, next).some((t) => JSON.stringify(t).includes('已对照原文')))
  assert.equal(run.items.find((x) => x.ai).status, '待人工确认')
})
test('替换投标文件清空旧结论，替换招标文件需重新确认', () => {
  const a = sample()
  const revised = [a.docs[0], documentOf('投标文件', '质保3年')]
  a.docs = revised
  const items = []
  addAI(a, items, [])
  assert.equal(items.length, 0)
  invalidate(a.ai, revised, revised)
  assert.ok(!a.ai.results.length && a.ai.drafts.length)
  invalidate(a.ai, revised, [])
  assert.equal(a.ai.drafts.length, 0)
})
test('未确认、伪造引用、无依据的通过都不可直接入报告', () => {
  const a = sample(),
    x = a.ai.results[0]
  assert.throws(() => review(x, '符合要求', '已核实', ['B999']))
  assert.throws(() => review(x, '符合要求', '已核实', []))
  assert.throws(() => review(x, '待人工确认', '', []))
  a.ai.drafts[0].confirmed = false
  const out = []
  addAI(a, out, [])
  assert.equal(out.length, 0)
})
test('同一来源不重复计分，缺席证据不能自动加分', () => {
  const a = sample(),
    x = a.ai.results[0]
  x.score = { max: 10, value: 6, gap: 4 }
  const scores = []
  addAI(a, [], scores)
  assert.equal(scores[0].value, null)
  x.review = review(x, '符合要求', '核实数量', ['B1'])
  addAI(a, [], scores)
  assert.equal(scores.length, 1)
  assert.equal(scores[0].value, 6)
})
