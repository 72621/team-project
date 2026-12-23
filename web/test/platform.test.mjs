import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execute, init, documentOf } from '../audit/run.js'
import { pending } from '../audit/metrics.js'

const tender = '第一章 招标公告\n1.1 项目名称：测试平台\n1.2 投标人须具备独立法人资格'
const bid =
  '第一章 投标函\n1.1 项目名称：测试平台\n1.2 我司具备独立法人资格，统一社会信用代码（测试）'

function fakeEngine(itemsByRule) {
  const selected = []
  const checkCalls = []
  const engine = {
    select(rules, config) {
      selected.splice(0, selected.length, ...rules)
      return selected
    },
    async check(rule, bid, tender) {
      checkCalls.push(rule.id)
      const list = itemsByRule[rule.id] || []
      return list.map((x) => ({
        key: x.key,
        title: x.title,
        category: x.category || '资格',
        level: x.level || '中',
        status: x.status || '待人工确认',
        reason: x.reason || '原因',
        advice: x.advice || '建议',
        impact: x.impact || '影响',
        review: x.review || '',
        evidence: x.evidence || [],
      }))
    },
  }
  return { engine, checkCalls, selected }
}

function stateWithRules() {
  const state = init({ tender, bid })
  state.rules = [
    {
      id: 'r1',
      name: '规则一',
      category: '资格',
      priority: '常规',
      enabled: true,
      source: {
        file: '招标文件',
        kind: '招标文件',
        text: '1.2 投标人须具备独立法人资格',
        loc: '行 3',
        page: null,
        chapter: '',
      },
      standard: '1.2 投标人须具备独立法人资格',
      origin: '招标',
      reference: '招标文件 行 3',
    },
    {
      id: 'r2',
      name: '规则二',
      category: '资格',
      priority: '常规',
      enabled: true,
      source: {
        file: '招标文件',
        kind: '招标文件',
        text: '1.1 项目名称：测试平台',
        loc: '行 2',
        page: null,
        chapter: '',
      },
      standard: '1.1 项目名称：测试平台',
      origin: '招标',
      reference: '招标文件 行 2',
    },
    {
      id: 'r3',
      name: '规则三',
      category: '资格',
      priority: '常规',
      enabled: true,
      source: {
        file: '招标文件',
        kind: '招标文件',
        text: '1.3 不接受联合体',
        loc: '行 3',
        page: null,
        chapter: '',
      },
      standard: '1.3 不接受联合体',
      origin: '招标',
      reference: '招标文件 行 3',
    },
  ]
  return state
}

test('暂停后恢复执行不重复处理已完成规则', async () => {
  const state = stateWithRules()
  state.rules = state.rules.slice(0, 2)
  const itemsByRule = {
    r1: [
      {
        key: 'k1',
        title: '问题一',
        status: '待人工确认',
        evidence: [
          { file: '投标文件', kind: '投标文件', text: '1.2 我司具备独立法人资格', loc: '行 3' },
        ],
      },
    ],
    r2: [
      {
        key: 'k2',
        title: '问题二',
        status: '符合要求',
        evidence: [
          { file: '投标文件', kind: '投标文件', text: '1.1 项目名称：测试平台', loc: '行 2' },
        ],
      },
    ],
  }
  const { engine, checkCalls } = fakeEngine(itemsByRule)
  let paused = false
  const stopped = await execute(
    state,
    { engine },
    () => {
      paused = true
    },
    () => paused
  )
  assert.equal(stopped, null)
  assert.deepEqual(checkCalls, ['r1'])
  const run = await execute(JSON.parse(JSON.stringify(state)), { engine })
  assert.deepEqual(checkCalls, ['r1', 'r2'])
  assert.equal(run.items.length, 2)
})
test('检查失败可重试且返回数组', async () => {
  const state = stateWithRules()
  state.rules = state.rules.slice(0, 1)
  let fail = true
  const engine = {
    select(rules) {
      return rules
    },
    async check(rule) {
      if (fail) throw new Error('模拟检查异常')
      return [
        {
          key: 'k-retry',
          title: '重试成功问题',
          status: '待人工确认',
          evidence: [
            { file: '投标文件', kind: '投标文件', text: '1.2 我司具备独立法人资格', loc: '行 3' },
          ],
        },
      ]
    },
  }
  let run = await execute(
    state,
    { engine },
    () => {},
    () => false
  )
  assert.equal(run.items.length, 1)
  assert.equal(run.items[0].status, '检查失败')
  assert.equal(run.items[0].key, 'failed/r1')
  state.runs.push(run)
  fail = false
  run = await execute(
    state,
    { engine },
    () => {},
    () => false
  )
  assert.equal(run.items.length, 1)
  assert.equal(run.items[0].status, '待人工确认')
  assert.equal(run.items[0].key, 'k-retry')
  assert.equal(run.diff.fixed.length, 0)
  assert.deepEqual(run.diff.added, ['重试成功问题'])
})

test('场景15修订后fixed及新问题', async () => {
  const state = stateWithRules()
  state.rules = state.rules.slice(0, 2)
  const oldItems = [
    {
      rule: state.rules[0],
      key: 'old-1',
      title: '旧问题一',
      category: '资格',
      level: '高',
      status: '待人工确认',
      reason: '旧原因',
      advice: '旧建议',
      impact: '旧影响',
      review: '',
      evidence: [{ file: '投标文件', kind: '投标文件', text: '旧证据', loc: '行 3' }],
    },
    {
      rule: state.rules[1],
      key: 'old-2',
      title: '旧问题二',
      category: '资格',
      level: '中',
      status: '待人工确认',
      reason: '旧原因',
      advice: '旧建议',
      impact: '旧影响',
      review: '',
      evidence: [{ file: '投标文件', kind: '投标文件', text: '旧证据', loc: '行 2' }],
    },
  ]
  state.runs = [{ items: oldItems }]
  const itemsByRule = {
    r1: [
      {
        key: 'old-1',
        title: '旧问题一',
        status: '符合要求',
        evidence: [{ file: '投标文件', kind: '投标文件', text: '新证据', loc: '行 3' }],
      },
    ],
    r2: [
      {
        key: 'old-2',
        title: '旧问题二',
        status: '待人工确认',
        evidence: [{ file: '投标文件', kind: '投标文件', text: '新证据', loc: '行 2' }],
      },
      {
        key: 'new-1',
        title: '新增问题',
        status: '待人工确认',
        evidence: [{ file: '投标文件', kind: '投标文件', text: '新证据', loc: '行 4' }],
      },
    ],
  }
  const { engine } = fakeEngine(itemsByRule)
  const run = await execute(
    state,
    { engine },
    () => {},
    () => false
  )
  assert.deepEqual(run.diff.fixed, ['旧问题一'])
  assert.deepEqual(run.diff.remain, ['旧问题二'])
  assert.deepEqual(run.diff.added, ['新增问题'])
  assert.equal(run.items.length, 3)
  assert.equal(pending(run.items.find((i) => i.key === 'old-1')), false)
})

import { actual, total, rate, focusRows } from '../audit/metrics.js'
import { tables } from '../audit/tables.js'
import { excel } from '../audit/excel.js'
import { word } from '../files.js'
import { unzipSync, strFromU8 } from 'fflate'
test('分值不完整不合计，人工零分有效，越界回退', () => {
  const s = { name: '价格', value: null, max: 20 }
  assert.equal(total([s]), '暂无法计算')
  assert.equal(total([]), '暂无法计算')
  assert.equal(actual({ ...s, manual: 0 }), 0)
  assert.equal(actual({ ...s, value: 5, manual: 30 }), 5)
  assert.equal(rate({ fixed: ['a'], remain: ['b'], unknown: ['c'], added: ['d'] }), '33%')
  assert.equal(rate({ added: ['d'] }), '—')
  assert.equal(pending({ review: '标记误报', status: '不符合要求' }), false)
})
test('场景16 部分解析失败不通过，未执行重点独立统计', async () => {
  const state = stateWithRules()
  state.rules.forEach((r) => (r.priority = '重点'))
  state.docs.push({ ...documentOf('人员证明', '', '扫描件.png'), warnings: ['OCR 失败'] })
  const { engine } = fakeEngine({ r1: [{ key: 'one', status: '符合要求', title: '证书' }] })
  engine.select = (rules) => rules.slice(0, 1)
  const run = await execute(state, { engine, scorer: { score: () => [{ value: 3, max: 3 }] } })
  assert.equal(
    run.items.some((i) => i.status === '符合要求'),
    false
  )
  assert.equal(run.scores[0].value, null)
  assert.deepEqual(
    focusRows(run).map((g) => g.status),
    ['待确认', '未完成', '未完成']
  )
})
test('原版真实运行，修订后缺证据不计已整改，导出保留原文及十三个章节', async () => {
  const a = init({ tender: '质保期不少于3年', bid: '质保期2年' })
  const r = await execute(a, {})
  a.runs.push(r)
  assert.equal(r.items.length, 1)
  a.docs[1] = documentOf('投标文件', '质保期3年')
  const next = await execute(a, {})
  assert.equal(next.diff.fixed.length, 0)
  assert.equal(next.diff.unknown.length, 1)
  const p = { audit2: a, name: '<测试&项目>', updated: Date.now() }
  const data = tables(p, r)
  assert.equal(data.length, 13)
  assert.equal(data[9].name, '模拟评标')
  const x = unzipSync(new Uint8Array(await excel(data).arrayBuffer()))
  assert.equal(Object.keys(x).filter((k) => k.startsWith('xl/worksheets')).length, 13)
  const w = unzipSync(new Uint8Array(await word({ ...p, tables: data }, 'v2').arrayBuffer()))
  assert.match(strFromU8(w['word/document.xml']), /质保期2年/)
  assert.match(strFromU8(w['word/document.xml']), /&lt;测试&amp;项目&gt;/)
})
