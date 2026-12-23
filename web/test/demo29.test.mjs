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

import { cloudProject, nextDemo, demoBundle } from '../audit/phase3/demo.js'

// Oracle stays outside the app. One alert can report several independent typos.
const cases = []
function group(prefix, category, rows) {
  rows.forEach(([term, reason, last], index) =>
    cases.push({
      id: prefix + (index + 1),
      category,
      reason,
      active: last === 0 ? [2] : last === 1 ? [1] : [1, 2],
      matches: (i) =>
        i.category === category &&
        (term.startsWith('yh/') ? i.rule.source?.scoreId === term : i.reason.includes(term)),
    })
  )
}
group('F', '废标项', [
  ['已过期', '体系证书2025到期，换为2027', 1],
  ['到场时间', '3小时超过2小时，改2', 1],
  ['日志留存', '90天不足180天，改180', 1],
  ['设备数量', '12台不足20台，改20'],
  ['可用率', '96%低于99%，改99%'],
])
group('N', '负偏离', [
  ['响应时间 负偏离', '60分钟超过30分钟，改30', 1],
  ['恢复时间 负偏离', '8小时超过4小时，改4'],
  ['主链路带宽', '800不足1000Mbps，改1000', 1],
  ['备用链路带宽', '200不足500Mbps，改500'],
  ['时延 负偏离', '40超过20毫秒，改20', 1],
  ['功耗 负偏离', '110超过80W，改80'],
])
group('V', '评分点可见性', [
  ['yh/backup', '缺备份策略，补异地备份', 1],
  ['yh/migration', '缺迁移计划，补周末切换', 1],
  ['yh/duty', '缺值班制度，补轮班'],
  ['yh/privacy', '缺隐私指引，补最小授权'],
])
group('S', '最高分档', [
  ['yh/campus', '业绩3/4/5个，6/8/10分'],
  ['yh/drill', '演练1场不足3场，改3', 1],
  ['yh/patent', '专利1项不足2项，改2'],
  ['yh/site', '驻点1个不足2个，改2'],
])
group('C', '跨册一致性', [
  ['交付期 口径冲突', '45与30天，统一30', 1],
  ['质保期 口径冲突', '1与3年，统一3', 1],
  ['服务期限 口径冲突', '2与5年，统一5', 1],
  ['付款条件 口径冲突', '70%与50%，统一50%'],
  ['品牌 口径冲突', '雨湾与澄屿，统一澄屿'],
  ['型号 口径冲突', 'CY30与CY80，统一CY80'],
  ['项目编号 口径冲突', 'V2误写YH-92，恢复YH-29', 0],
])
group('W', '文字质量', [
  ['待填写', '补联系人', 1],
  ['保正', '改保证', 1],
  ['进行进行', '删除重复动词', 1],
  ['请删除', '清除模板提示'],
  ['投彪', '改投标'],
])

function compare(items, version) {
  const alerts = items.filter((i) => ['不符合要求', '证据不足'].includes(i.status))
  const matched = new Set()
  const result = {
    hit: [],
    miss: [],
    falsePositive: [],
    uncertain: [],
    duplicates: [],
    expected: {},
  }
  for (const c of cases) {
    const active = c.active.includes(version)
    result.expected[c.id] = [
      active
        ? version === 1
          ? '异常'
          : c.active.includes(1)
            ? '仍异常'
            : '新增'
        : version === 1
          ? '无异常'
          : '已修复',
      c.reason,
    ]
    const found = alerts.filter(c.matches)
    if (!active) continue
    found.forEach((i) => matched.add(i))
    result[found.length ? 'hit' : 'miss'].push(c.id)
    if (found.length > 1) result.duplicates.push([c.id, found.map((i) => i.key)])
  }
  for (const i of alerts)
    if (!matched.has(i))
      result[i.status === '证据不足' ? 'uncertain' : 'falsePositive'].push({
        key: i.key,
        reason: i.reason,
        ids: cases.filter((c) => c.matches(i)).map((c) => c.id),
      })
  return result
}

test('三版独立问题清单、历史隔离和客观分复算', async () => {
  let p = cloudProject()
  for (const v of [1, 2, 3]) {
    const a = p.audit2
    const r = await run(p)
    const result = compare(r.items, v)
    if (process.env.DEMO29_REPORT) console.log(JSON.stringify({ v, ...result }))
    assert.equal(result.hit.length + result.miss.length, [30, 16, 0][v - 1])
    assert.deepEqual(result.miss, [])
    assert.equal(r.scores[0].value, 4 + 2 * v)
    assert.equal(r.scores.at(-2).range, '0–8 分')
    assert.equal(r.scores.at(-1).value, null)
    assert.equal(a.docs.length, 10)
    assert.ok(a.docs.some((d) => d.units.some((u) => u.status === 'blank')))
    assert.equal(
      r.items.some((i) => i.reason.includes('响应时间 负偏离')),
      v === 1
    )
    assert.equal(
      r.items.some((i) => i.reason.includes('恢复时间 负偏离')),
      v !== 3
    )
    assert.equal(
      r.items.some((i) => i.reason.includes('项目编号 口径冲突')),
      v === 2
    )
    a.runs.push(r)
    if (v < 3) p = nextDemo(p)
  }
  assert.deepEqual(
    p.audit2.runs.map((r) => r.scores[0].value),
    [6, 8, 10]
  )
  assert.throws(() => nextDemo({ ...p, demo: false }))
  assert.deepEqual(demoBundle(), demoBundle())
})

test('链路换序后仅备用链路降档', async () => {
  const { docs } = demoBundle(3)
  const link = docs.find((d) => d.id === 'tech').rows.find((r) => r.text.includes('链路'))
  link.text = '主链路带宽1000Mbps，备用链路带宽200Mbps。'
  const result = await run(demoProject(docs))
  const bad = result.items.filter((i) => i.reason.includes('带宽 负偏离'))
  assert.ok(
    bad.length && bad.every((i) => i.reason.includes('备用链路') && !i.reason.includes('主链路'))
  )
})

test('暂停中的 AI 或仅有上版复跑记录不能切版', () => {
  const p = cloudProject()
  p.audit2.runs.push({}, {})
  p.audit2.ai = { job: { state: 'paused' } }
  assert.throws(() => nextDemo(p))
  p.audit2.ai.job = null
  const v2 = nextDemo(p)
  assert.throws(() => nextDemo(v2))
})
