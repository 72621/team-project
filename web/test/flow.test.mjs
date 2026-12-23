import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../browser.js'

test('智慧校园样例覆盖六类风险', async () => {
  const p = await api('example')
  const a = await api('audit', p)
  assert.deepEqual([a.covered, a.total, a.issues.length], [8, 9, 7])
  assert.deepEqual(
    new Set(a.issues.map((x) => x.category)),
    new Set(['废标风险', '负偏离', '最高分档', '评分点可见性', '跨册一致性', '文字质量'])
  )
})
test('修订响应时限只消除对应风险', async () => {
  const p = await api('example')
  const a = await api('audit', { ...p, bid: p.bid.replace('2小时', '30分钟') })
  assert.equal(a.issues.length, 6)
  assert.equal(
    a.issues.some((x) => x.category === '废标风险'),
    false
  )
  assert.equal(p.versions[0].issues.length, 7)
})
test('带宽单位换算和负偏离', async () => {
  for (const [speed, n] of [
    [1000, 0],
    [500, 1],
  ]) {
    const r = await api('audit', {
      tender: '出口带宽至少1Gbps。',
      bid: '出口带宽为' + speed + 'Mbps。',
    })
    assert.equal(r.issues.length, n)
  }
})
test('新项目不引用模拟知识，报价交给商务审核', async () => {
  const { kb } = await api('state')
  const project = { tender: '出口带宽至少1Gbps。' }
  const d = await api('draft', { project, kb, ai: false })
  assert.equal(d.rows[0].source, '')
  const demo = await api('draft', { project: await api('example'), kb, ai: false })
  assert.ok(demo.rows[0].source)
  assert.match(demo.rows.at(-1).answer, /待商务核定/)
})
