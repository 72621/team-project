import test from 'node:test'
import assert from 'node:assert/strict'
import { demoBundle } from '../audit/phase3/demo.js'
import { split } from '../audit/run.js'
import { score } from '../audit/score.js'
import { actual } from '../audit/metrics.js'
import {
  adopt,
  allocate,
  difference,
  summary,
  opportunitySnapshot,
} from '../audit/phase3/opportunities.js'

function setup() {
  const input = demoBundle()
  const { tender, bid } = split(input.docs)
  const scores = score(tender, bid)
  const snapshot = () => opportunitySnapshot(scores, input)
  return {
    scores,
    input,
    snapshot,
    rows: () => snapshot().opportunities.filter((o) => o.index === 0),
  }
}
test('业绩 6/10，理论 4，现有 2，补件 2；采纳只生成一次本地任务', () => {
  const { scores, snapshot, input } = setup()
  input.assets.push(structuredClone(input.assets[3]))
  const run = { scores, phase3: snapshot() }
  const rows = run.phase3.opportunities
  assert.equal(actual(scores[0]), 6)
  assert.equal(difference(scores[0]), 4)
  assert.equal(summary(rows, 'ready'), 2)
  assert.equal(summary(rows, 'missing'), 2)
  assert.equal(rows[0].evidence.length, 2)
  const old = JSON.stringify(scores)
  adopt(run, rows[0].id)
  adopt(run, rows[0].id)
  assert.equal(run.phase3.opportunityTasks.length, 1)
  assert.equal(JSON.stringify(scores), old)
  scores[0].manual = 9
  const adjusted = allocate(scores, rows)
  assert.equal(summary(adjusted, 'ready'), 1)
  assert.equal(summary(adjusted, 'missing'), 0)
  assert.equal(scores[0].value, 6)
})
test('删除验收证明、已引用材料、评分证据和过期状态', () => {
  const { input, scores, rows, snapshot } = setup()
  const phase3 = snapshot()
  input.assets[3].acceptance = null
  assert.equal(rows()[0].kind, 'missing')
  assert.equal(phase3.opportunities[0].kind, 'ready')
  phase3.opportunitiesStale = true
  adopt({ scores, phase3 }, phase3.opportunities[0].id)
  assert.deepEqual(phase3.opportunityTasks, [])
  input.assets[0].contract = null
  assert.equal(rows()[0].kind, 'unknown')
  scores[0].evidence = []
  assert.match(rows()[0].reason, /证据/)
})
test('资格逐项匹配，日期按指定口径，互斥组优先保留齐备材料', () => {
  for (const patch of [
    { company: '其他主体' },
    { type: '交通' },
    { amount: 99 },
    { accepted: '2023-12-31' },
  ]) {
    const { input, rows } = setup()
    Object.assign(input.assets[3], patch)
    assert.equal(rows()[0].kind, 'gap')
  }
  const { input, rows } = setup()
  input.assets[3].exclusiveGroup = input.assets[4].exclusiveGroup = 'same'
  assert.equal(summary(rows(), 'missing'), 0)
  input.assets[3].accepted = '2025-02-30'
  assert.equal(rows()[0].kind, 'unknown')
  input.policies[0].dateField = 'signed'
  assert.equal(rows()[0].kind, 'unknown')
})
test('未知、主观、模型推测及冲突附件不得折成确定分', () => {
  const { input, scores, snapshot, rows } = setup()
  const list = snapshot().opportunities
  for (const index of [8, 9]) assert.equal(list.find((o) => o.index === index).maxGain, null)
  assert.equal(list.find((o) => o.index === 1).kind, 'decision')
  input.assets.push({ ...input.assets[3], amount: 1 })
  assert.equal(rows()[0].kind, 'unknown')
  scores[0].reason = 'AI 评分建议 · 推测'
  assert.equal(rows()[0].maxGain, null)
  scores[0].max = null
  assert.equal(difference(scores[0]), null)
})

test('引用相同原件或条款变更时不得继续推荐', () => {
  const { input, scores, rows } = setup()
  input.assets[4].contract = input.assets[3].contract
  assert.ok(rows().every((r) => r.kind === 'unknown'))
  scores[0].source.text = scores[0].source.text.replace('100万元', '200万元')
  assert.match(rows()[0].reason, /条款已变更/)
})

test('重复合同记录携带其他合同原件时仍须标为冲突', () => {
  const { input, rows } = setup()
  input.assets.push({ ...input.assets[3], contract: input.assets[4].contract })
  assert.ok(rows().every((r) => r.kind === 'unknown'))
})
