import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { projectRules, matrix, supplement } from '../audit/coverage.js'
import { extract, clauses } from '../audit/parse.js'
import { init, execute, split, documentOf } from '../audit/run.js'
import { tables } from '../audit/tables.js'
import * as engine from '../audit/engine.js'
import * as scorer from '../audit/score.js'
const fixture = (n) =>
  readFileSync(new URL('../../desktop/现场演示/' + n + '.txt', import.meta.url), 'utf8')
function setup(tender, bid) {
  const a = init({ tender, bid })
  const rows = split(a.docs)
  a.rules = projectRules(rows.tender, [], rows.bid)
  return a
}
async function audit(a) {
  const run = await execute(a, { engine, scorer })
  a.runs.push(run)
  return run
}
test('演示标书五行全部有规则，响应超时和跨册工期矛盾不能漏掉', async () => {
  const a = setup(fixture('招标要求'), fixture('投标初稿'))
  const x = await audit(a)
  assert.equal(x.coverage.length, 5)
  assert.ok(x.coverage.every((c) => c.names.length))
  assert.equal(x.coverage[1].status, '不符合要求')
  assert.equal(x.coverage[2].status, '不符合要求')
  assert.ok(
    x.items.some(
      (i) => i.category === '跨册一致性' && i.status === '不符合要求' && i.reason.includes('交付期')
    )
  )
  assert.ok(!x.items.some((i) => /一级标题|财务/.test(i.title)))
  assert.ok(
    tables({ name: '演示', audit2: a }, x)
      .find((t) => t.name === '文件覆盖')
      .rows.some((r) => r[1] === x.coverage[1].part)
  )
})
test('三次复核：同一行只修复响应不能关闭恢复问题', async () => {
  const tender = '★故障响应不超过30分钟，故障恢复不超过4小时。'
  const a = setup(tender, '故障响应60分钟，故障恢复8小时。')
  const first = await audit(a)
  assert.deepEqual(
    first.coverage.map((x) => x.status),
    ['不符合要求', '不符合要求']
  )
  assert.equal(first.coverage[1].row.text, tender)
  a.docs[1] = documentOf('投标文件', '故障响应30分钟，故障恢复8小时。')
  const partial = await audit(a)
  assert.deepEqual(partial.diff.fixed, ['故障响应时间'])
  assert.deepEqual(partial.diff.remain, ['故障恢复时间'])
  assert.deepEqual(
    partial.coverage.map((x) => x.status),
    ['符合要求', '不符合要求']
  )
  a.docs[1] = documentOf('投标文件', '故障响应30分钟，故障恢复4小时。')
  assert.deepEqual((await audit(a)).diff.fixed, ['故障恢复时间'])
})
test('连接词、全角数字、分号及评分档位', () => {
  for (const sep of ['以及', '且', '并且', '；', '，', '。']) {
    const c = clauses({ text: '故障响应≤３０分钟' + sep + '到场时间≤2小时' })
    assert.equal(c.length, 2, sep)
  }
  assert.equal(clauses({ text: '同类业绩满2个得1分，满5个得3分。' }).length, 1)
  assert.equal(clauses({ text: '同类业绩满2个得1分；满5个得3分。' }).length, 1)
  assert.equal(clauses({ text: '响应时间30分钟，4小时内恢复' }).length, 2)
  assert.equal(clauses({ text: '交付工期30天，否则否决投标。' }).length, 1)
})
test('同文不同类型分别保留编辑和来源，重复原文位置均可追溯', () => {
  const text = '技术要求：设备必须支持 IPv6，否则否决投标。'
  const rows = documentOf('招标文件', text + '\n' + text).rows
  const rules = extract(rows)
  assert.equal(rules.length, 2)
  rules[1].note = '仅技术'
  const result = projectRules(rows, rules)
  assert.deepEqual(
    result.map((r) => r.name),
    ['废标及否决', '技术参数及设备']
  )
  assert.deepEqual(
    result.map((r) => r.note),
    ['', '仅技术']
  )
  assert.equal(matrix(rows, result, {}).length, 2)
})
test('未识别、排除、专项未启用、证据不足、人工覆盖各有独立状态', async () => {
  const a = setup('封面说明\n故障响应不超过30分钟', '投标资料')
  const { tender } = split(a.docs)
  const [gap, linked] = matrix(tender, a.rules, a.config)
  assert.equal(gap.status, '未识别')
  assert.equal(linked.status, '已配置')
  a.config.dispositions = { [gap.key]: { reason: '封面' } }
  const x = await audit(a)
  assert.deepEqual(
    x.coverage.map((r) => r.status),
    ['人工排除', '待核实']
  )
  assert.equal(matrix(tender, a.rules, { mode: '专项', category: '技术' })[1].status, '未全部启用')
  const title = a.rules.find((r) => r.name === '一级标题对应检查')
  assert.equal(title.enabled, false)
  title.manual = title.enabled = true
  assert.ok(projectRules(tender, a.rules).find((r) => r.id === title.id).enabled)
})

test('人工补录要求必须有对应证据，替换招标文件后旧补录规则待核对', async () => {
  const a = setup('应部署双活集群', '故障响应30分钟')
  const [entry] = matrix(split(a.docs).tender, a.rules, a.config)
  const added = supplement(entry, '双活集群')
  a.rules.push(added)
  a.config.dispositions = { [entry.key]: { ruleId: added.id } }
  const run = await audit(a)
  assert.equal(run.coverage[0].status, '待核实')
  assert.equal(run.items.find((i) => i.rule.id === added.id).status, '证据不足')
  assert.equal(projectRules([], a.rules).find((r) => r.id === added.id).enabled, false)
})

test('条件变动后不丢失旧版人工编辑，也不自动执行失效依据', () => {
  const a = setup('故障响应时间30分钟', '故障响应30分钟')
  const old = a.rules[0]
  old.version = 2
  old.note = '人工补充'
  const changed = projectRules(documentOf('招标文件', '故障响应时间15分钟').rows, a.rules)
  const retired = changed.find((r) => r.id === old.id)
  assert.equal(retired.note, '人工补充')
  assert.equal(retired.enabled, false)
  assert.ok(changed.some((r) => r.standard.includes('15分钟') && r.enabled))
})
