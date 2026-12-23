import test from 'node:test'
import assert from 'node:assert/strict'
import { init, split, execute } from '../audit/run.js'
import { extract, conditionText } from '../audit/parse.js'
import * as engine from '../audit/engine.js'
import { projectRules } from '../audit/coverage.js'
import { reviewRows, coverageStats } from '../audit/review.js'
import { tables } from '../audit/tables.js'
async function audit(tender, bid, previous, modify) {
  const a = init({ tender, bid })
  const rows = split(a.docs)
  a.rules = projectRules(rows.tender, [], rows.bid)
  if (previous) a.runs.push(previous)
  modify?.(a)
  return execute(a, { engine })
}
test('同一行按字段判断，功耗超标不污染已达标带宽', async () => {
  const x = await audit('出口带宽至少1Gbps，功耗不高于40W。', '带宽1000Mbps，功耗50W。')
  assert.deepEqual(
    x.coverage.map((c) => c.status),
    ['符合要求', '不符合要求']
  )
  assert.equal(x.coverage[0].evidenceRows[0].text, '带宽1000Mbps，功耗50W。')
})
test('主备链路分别绑定同量纲门槛，交换应答顺序不影响核验', async () => {
  const tender = '主链路带宽至少1Gbps，备用链路带宽至少500Mbps'
  const ok = await audit(tender, '备用链路带宽600Mbps，主链路带宽1Gbps')
  assert.ok(ok.coverage.every((c) => c.status === '符合要求'))
  const fail = await audit(tender, '主链路带宽600Mbps，备用链路带宽1Gbps')
  assert.deepEqual(
    fail.coverage.map((c) => c.status),
    ['不符合要求', '符合要求']
  )
})
test('否定和承诺按协议隔离，否决必须有依据', async () => {
  const a = await audit('设备须支持IPv4和IPv6，否则否决投标', '支持IPv4，不支持IPv6')
  assert.ok(
    a.items.some((i) => i.category === '废标项' && i.status === '不符合要求' && i.slot === 'ipv6')
  )
  assert.ok(a.items.some((i) => i.slot === 'ipv4' && i.status === '符合要求'))
  const b = await audit('★设备必须支持IPv6', '计划支持IPv6')
  assert.equal(b.coverage[0].status, '待核实')
  assert.ok(!b.items.some((i) => i.category === '废标项'))
  const c = await audit('带宽至少1Gbps', '带宽1Gbps，不支持IPv6')
  assert.equal(c.coverage[0].status, '符合要求')
})
test('过期认证、缺证和缺少截止日期分别处理', async () => {
  const tender = '必须提供有效的质量管理体系认证证书'
  for (const [bid, status] of [
    ['质量管理体系认证证书已过期', '不符合要求'],
    ['企业营业执照', '待核实'],
    ['质量管理体系认证证书未过期', '待核实'],
  ]) {
    const x = await audit(tender, bid)
    assert.equal(x.coverage[0].status, status)
    assert.ok(!x.items.some((i) => i.title === '证书有效期'))
  }
})
test('重编号、换行号和调序保留条件身份，变化的阈值不能冒充整改', async () => {
  const a = await audit(
    '1. 故障响应不超过30分钟，故障恢复不超过4小时',
    '故障响应1小时，故障恢复8小时'
  )
  const b = await audit(
    '说明\n2. 故障恢复不超过4小时，故障响应不超过30分钟',
    '故障响应30分钟，故障恢复8小时',
    a
  )
  assert.deepEqual(b.diff.fixed, ['故障响应时间'])
  assert.deepEqual(b.diff.remain, ['故障恢复时间'])
  const review = reviewRows(a, b)
  assert.equal(review[0].status, '部分整改')
  assert.equal(review[0].fixed, 1)
  assert.match(review[0].conditions[0].before.evidenceRows[0].text, /1小时/)
  const c = await audit(
    '故障响应不超过30分钟，故障恢复不超过9小时',
    '故障响应30分钟，故障恢复8小时',
    b
  )
  assert.equal(reviewRows(b, c).find((x) => x.source.text.includes('故障')).status, '无法确认')
  assert.equal(c.diff.fixed.length, 0)
  assert.notEqual(conditionText('1.5Gbps'), conditionText('2.5Gbps'))
  const report = tables({ audit2: { runs: [a, b] } }, b)
  assert.ok(report.find((t) => t.name === '整改任务').rows.some((r) => r[0] === '部分整改'))
})
test('同文不同章节隔离，相同章节多个来源合并', () => {
  const row = { file: '招标', text: '质保期至少3年', chapter: '硬件' }
  assert.equal(extract([row, { ...row, chapter: '软件' }, row]).length, 2)
})
test('配置和核验分母排除人工排除项，待核实不算已核验', () => {
  const rows = ['符合要求', '不符合要求', '人工排除', '未识别', '待核实'].map((status) => ({
    status,
  }))
  assert.deepEqual(coverageStats(rows), { done: 2, open: 2, total: 4, excluded: 1, percent: '50%' })
  assert.equal(coverageStats([{ status: '已配置' }], true).percent, '100%')
  assert.equal(coverageStats([]).percent, '—')
})
test('停用、解析缺口和缺证不计整改，全部满足才能关闭', async () => {
  const tender = '故障响应不超过30分钟，故障恢复不超过4小时'
  const before = await audit(tender, '故障响应1小时，故障恢复8小时')
  const ok = '故障响应20分钟，故障恢复3小时'
  const full = await audit(tender, ok, before)
  assert.equal(reviewRows(before, full)[0].status, '已整改')
  for (const modify of [
    (a) => (a.rules[0].enabled = false),
    (a) => a.docs[1].warnings.push('第3页未识别'),
    (a) => (a.docs[1].rows[0].text = '未作承诺'),
  ]) {
    const after = await audit(tender, ok, before, modify)
    assert.notEqual(reviewRows(before, after)[0].status, '已整改')
  }
})
