import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../browser.js'
import { addAI, signature } from '../audit/ai.js'
import { prepare, changeDocs, revise } from '../proposal/flow.js'
import { documentOf, execute, split } from '../audit/run.js'
import { matrix } from '../audit/coverage.js'
import { disposition } from '../audit/phase3/coverageStats.js'
import { reviewRows } from '../audit/review.js'
import { total } from '../audit/metrics.js'
import { tables } from '../audit/tables.js'
import { addStandard } from '../audit/standards.js'
import * as engine from '../audit/engine.js'
import * as scorer from '../audit/score.js'

const bandwidth = '★ 互联网出口带宽不低于1Gbps，否则否决投标。'
function project(tender, bid) {
  const p = { name: '模拟验证', tender, bid }
  const a = prepare(p)
  changeDocs(p, a.docs)
  return p
}
const run = (p) => execute(p.audit2, { engine, scorer })

test('否定应答不能关闭否决项，满足原条件才算已整改', async () => {
  const p = project(bandwidth, '互联网出口带宽200Mbps。')
  const a = p.audit2
  const first = await run(p)
  a.runs.push(first)
  for (const qualifier of ['未达到', '低于', '无法达到', '不足', '未能达到']) {
    const bid = '互联网出口带宽' + qualifier + '1Gbps。'
    revise(p, a.docs[1], bid, '交付')
    const result = await run(p)
    assert.equal(result.coverage[0].status, '不符合要求', bid)
    assert.ok(result.items.some((i) => i.category === '废标项' && i.status === '不符合要求'))
    assert.deepEqual(result.diff.fixed, [])
    assert.notEqual(reviewRows(first, result)[0].status, '已整改')
    assert.ok(
      (await api('audit', { tender: bandwidth, bid })).issues.some((i) => i.category === '废标风险')
    )
  }
  revise(p, a.docs[1], '互联网出口带宽不低于1Gbps。', '交付')
  assert.equal(reviewRows(first, await run(p))[0].status, '已整改')
})

test('承诺区间与要求部分重叠时不能直接判通过', async () => {
  for (const [tender, bid] of [
    [bandwidth, '出口带宽不超过1Gbps。'],
    [bandwidth, '出口带宽低于2Gbps。'],
    ['故障响应时间不超过30分钟。', '故障响应时间至少30分钟。'],
  ]) {
    const result = await run(project(tender, bid))
    assert.equal(result.coverage[0].status, '待核实', bid)
    assert.ok(result.items.some((i) => i.status === '待人工确认'))
  }
})

test('网页两套质检都区分比特和字节，要求和应答两侧均换算', async () => {
  for (const [limit, speed, pass] of [
    ['1Gbps', '200Mb/s', false],
    ['1Gbps', '200MB/s', true],
    ['1Gbps', '125MB/s', true],
    ['1Gbps', '124MB/s', false],
    ['1Gbps', '0.2Gb/s', false],
    ['1Gbps', '0.2GB/s', true],
    ['200MB/s', '1Gbps', false],
    ['1Gbps', '1000Mbps', true],
  ]) {
    const tender = bandwidth.replace('1Gbps', limit)
    const bid = '互联网出口带宽为' + speed
    const result = await run(project(tender, bid))
    assert.equal(result.coverage[0].status, pass ? '符合要求' : '不符合要求', speed)
    assert.equal((await api('audit', { tender, bid })).issues.length, pass ? 0 : 1, speed)
  }
})

test('合同缺失、无关、重复或缺少配套验收证明时不能自动加分', async () => {
  const rule = '同类项目业绩每个得2分，最高10分，须提供合同。'
  for (const bid of [
    '同类项目业绩有5个',
    '同类项目业绩有5个，未提供合同。',
    '同类项目业绩有1个\n员工劳动合同1份。',
    '同类项目业绩有2个\nHT-01 合同\nHT-01 合同',
    '同类项目业绩不足1个\nHT-01 合同',
  ]) {
    const result = await run(project(rule, bid))
    assert.equal(result.scores[0].value, null)
    assert.equal(total(result.scores), '暂无法计算')
    assert.notEqual(result.coverage[0].status, '符合要求')
  }
  const tender = rule.replace('须提供合同', '须附合同及验收证明')
  const bid = '同类项目业绩有2个\nHT-01 合同 甲项目\nHT-01 验收证明\nHT-02 合同 乙项目'
  assert.equal((await run(project(tender, bid + '\nHT-03 验收证明'))).scores[0].value, null)
  const score = (await run(project(tender, bid + '\nHT-02 验收证明'))).scores[0]
  assert.equal(score.value, 4)
  assert.equal(score.evidence.length, 5)
})

test('复核过的 AI 分数也不能重复计入或覆盖缺少合同的评分项', async () => {
  const rule = '同类项目业绩每个得2分，最高10分，须提供合同。'
  const p = project(rule + '\n' + rule, '同类项目业绩有5个')
  const a = p.audit2
  const { scores } = await run(p)
  const decision = { status: '符合要求', reason: '已核对声明', evidenceIds: ['B1'] }
  a.ai.job = { state: 'done', signature: signature(a.docs) }
  a.ai.drafts = [
    {
      id: 'T2',
      sourceId: 'T2',
      quote: rule,
      name: '业绩',
      conditions: [rule],
      confirmed: true,
      formula: { kind: '累加' },
    },
  ]
  a.ai.results = [
    {
      inputId: 'T2',
      candidates: ['B1'],
      decision,
      review: decision,
      score: { max: 10, value: 10 },
    },
  ]
  addAI(a, [], scores)
  assert.equal(scores.length, 1)
  assert.equal(scores[0].value, null)
})

test('同章节重复评分只计一次并保留来源，独立章节分别计分', async () => {
  const rule = '同类项目业绩每个得2分，最高10分。'
  const p = project(rule + '\n' + rule, '同类项目业绩有5个。')
  const a = p.audit2
  const first = await run(p)
  a.runs.push(first)
  assert.equal(total(first.scores), 10)
  assert.equal(first.scores[0].sources.length, 2)
  const exportRows = tables(p, first).find((s) => s.name === '模拟评标').rows
  assert.match(exportRows[1][1], /行 1.*行 2/)
  assert.equal(exportRows.at(-1)[7], 10)
  const other = documentOf('招标文件', rule, '第二标包.txt')
  other.rows[0].chapter = '第二标包'
  changeDocs(p, [...a.docs, other])
  assert.equal(total((await run(p)).scores), 20)
})

test('追加补遗保留原文补录及排除记录，替换只清理对应文件', async () => {
  const p = project('实施方案由评委合议。\n封面说明', '实施方案见附件。')
  const a = p.audit2
  const entries = () => matrix(split(a.docs).tender, a.rules, a.config)
  const [first, cover] = entries()
  addStandard(a.config, first.row, '实施方案', 8, '招标附件')
  disposition(a.config, cover.key, { reason: '封面' })
  const extra = documentOf('招标文件', '服务方案另行评议。\n扉页说明', '补遗.txt')
  changeDocs(p, [...a.docs, extra])
  assert.equal(a.config.extraScores.length, 1)
  assert.equal(entries()[1].status, '人工排除')
  assert.equal(a.config.dispositionHistory.length, 1)
  assert.equal((await run(p)).scores.find((s) => s.supplement).max, 8)
  addStandard(a.config, extra.rows[0], '服务方案', 4, '补遗')
  disposition(a.config, entries().at(-1).key, { reason: '扉页' })
  changeDocs(p, [documentOf('招标文件', '新要求'), a.docs[1], extra])
  assert.deepEqual(
    a.config.extraScores.map((s) => s.name),
    ['服务方案']
  )
  assert.equal(a.config.dispositions[cover.key], undefined)
  assert.equal(entries().at(-1).status, '人工排除')
  assert.deepEqual(
    a.config.dispositionHistory.map((x) => x.reason),
    ['扉页']
  )
})
