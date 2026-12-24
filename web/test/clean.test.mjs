import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clean } from '../audit/clean.js'

test('PDF同页合并年度服务互联网出口带和宽租赁服务，质保期不少于和3年，独立要求不合并，过滤纯页码和点线目录，不丢服务期两年/否决条款，跨页不合并', () => {
  const input = [
    {
      file: 'a.pdf',
      page: 1,
      loc: '行1',
      kind: '招标文件',
      text: '年度服务互联网出口带',
      chapter: '',
    },
    { file: 'a.pdf', page: 1, loc: '行2', kind: '招标文件', text: '宽租赁服务', chapter: '' },
    { file: 'a.pdf', page: 1, loc: '行3', kind: '招标文件', text: '质保期不少于', chapter: '' },
    { file: 'a.pdf', page: 1, loc: '行4', kind: '招标文件', text: '3年', chapter: '' },
    { file: 'a.pdf', page: 1, loc: '行5', kind: '招标文件', text: '服务期两年', chapter: '' },
    { file: 'a.pdf', page: 1, loc: '行6', kind: '招标文件', text: '否决条款', chapter: '' },
    { file: 'a.pdf', page: 1, loc: '行7', kind: '招标文件', text: '12', chapter: '' },
    { file: 'a.pdf', page: 1, loc: '行8', kind: '招标文件', text: '..........', chapter: '' },
    { file: 'a.pdf', page: 2, loc: '行9', kind: '招标文件', text: '跨页内容', chapter: '' },
    { file: 'a.pdf', page: 2, loc: '行10', kind: '招标文件', text: '继续文字', chapter: '' },
  ]
  const result = clean(input)
  assert.equal(result.ignored.length, 1)
  assert.ok(result.rows.some((r) => r.text === '年度服务互联网出口带宽租赁服务'))
  assert.ok(result.rows.some((r) => r.text === '质保期不少于3年'))
  assert.ok(result.rows.some((r) => r.text === '服务期两年'))
  assert.ok(result.rows.some((r) => r.text === '否决条款'))
  assert.ok(result.rows.some((r) => r.text === '跨页内容'))
  assert.ok(result.rows.some((r) => r.text === '继续文字'))
  assert.ok(result.rows.some((r) => r.text === '12'))
  assert.ok(!result.rows.some((r) => r.text === '..........'))
  assert.ok(!result.rows.some((r) => r.text === '年度服务互联网出口带'))
  assert.ok(!result.rows.some((r) => r.text === '宽租赁服务'))
  assert.ok(!result.rows.some((r) => r.text === '质保期不少于'))
  assert.ok(!result.rows.some((r) => r.text === '3年'))
})

import { automate } from '../audit/automatic.js'
import { initialAI } from '../audit/ai.js'
test('本机一键质检保留未确认状态和原稿，不能切换为未授权的在线请求', async () => {
  const state = {
    config: { mode: '全量' },
    ai: initialAI('local'),
    docs: ['招标文件', '投标文件'].map((kind, i) => ({
      id: i,
      kind,
      rows: [{ text: '响应时间', loc: '1', file: 'a' }],
    })),
  }
  let calls = 0
  const answer = await automate(
    state,
    () => {},
    () => false,
    async (path, data) => {
      calls++
      if (data) {
        assert.equal(data.automatic, true)
        if (data.stage === 'verify') assert.equal(data.requirements[0].confirmed, false)
        return { id: data.stage }
      }
      return {
        state: 'done',
        items: path.split('?')[0].endsWith('extract')
          ? [{ draft: { id: 'T1', confirmed: true } }]
          : [{ inputId: 'T1', decision: { status: '待人工确认' } }],
      }
    }
  )
  assert.equal(calls, 4)
  assert.equal(answer.results.length, 1)
  assert.equal(state.ai.drafts.length, 0)
  state.ai.config.mode = 'online'
  await assert.rejects(
    automate(state, () => {}),
    /本机/
  )
})
