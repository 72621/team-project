import test from 'node:test'
import assert from 'node:assert/strict'
import {
  coverageSnapshot,
  conditionStats,
  disposition,
  originalStats,
} from '../audit/phase3/coverageStats.js'
import { matrix, projectRules } from '../audit/coverage.js'
import { decode, pdfLines, replaceDocs } from '../audit/input.js'
import { clean } from '../audit/clean.js'
import { zipSync, strToU8 } from 'fflate'
import { DOMParser } from '@xmldom/xmldom'
globalThis.DOMParser = DOMParser
const file = (text, name = '原文.txt') => decode(new File([text], name), '招标文件')

test('300 页两页失败，失败页没有行也保留位置，旧文档总量未知', () => {
  const units = Array.from({ length: 300 }, (_, i) => ({
    id: String(i),
    page: i + 1,
    kind: 'page',
    status: i < 298 ? 'ok' : 'failed',
    rowIds: [],
  }))
  const { files } = coverageSnapshot(
    [
      { id: 'a', units, rows: [] },
      { id: 'old', rows: [] },
    ],
    []
  )
  const g = files[0].groups[0]
  assert.deepEqual([g.done, g.total, g.failed], [298, 300, 2])
  assert.equal(files[0].gaps[1].row.page, 300)
  assert.deepEqual(files[1].groups, [])
})
test('100 段中 7 段待分类，复合条件拆分、重复引用不扩充分母', async () => {
  const d = await file(
    [
      ...Array(93).fill('故障响应不超过30分钟，故障恢复不超过4小时。'),
      ...Array(7).fill('待定内容'),
    ].join('\n')
  )
  const e = matrix(d.rows, projectRules(d.rows), {})
  const s = originalStats([d], [...e, ...e])
  assert.ok(e.length > 100)
  assert.deepEqual([s.done, s.total, s.pending], [93, 100, 7])
})
test('跨行原文、页码、说明都有去向，人工决定可恢复并保留原因', async () => {
  const d = await file('第 1 页\n质保期不少于\n3年\n备注：示例\n特殊文字')
  d.rows.forEach((r) => {
    r.page = 1
    r.file = 'a.pdf'
  })
  const rows = clean(d.rows).rows
  const rules = projectRules(rows),
    config = {}
  const entries = () => matrix(rows, rules, config)
  const key = entries().at(-1).key
  assert.equal(originalStats([d], entries()).done, 4)
  assert.throws(() => disposition(config, key, { reason: ' ' }))
  disposition(config, key, { reason: '封面' })
  assert.equal(originalStats([d], entries()).done, 5)
  disposition(config, key, null)
  assert.equal(config.dispositionHistory[1].reason, '封面')
  assert.equal(originalStats([d], entries()).done, 4)
})
test('12 条排除 2、明确 8、待核实 2，全量与专项分开，空分母不显示百分比', () => {
  const entries = Array.from({ length: 12 }, (_, i) => ({
    row: { rowId: String(i) },
    status: i < 2 ? '人工排除' : i < 8 ? '符合要求' : i < 10 ? '不符合要求' : '待核实',
    reason: '依据',
    complete: true,
    inScope: i >= 8,
  }))
  const { conditions, special } = coverageSnapshot([], entries, { mode: '专项', category: '技术' })
  assert.deepEqual([conditions.done, conditions.total, conditions.percent], [8, 10, '80%'])
  assert.equal(special.percent, '50%')
  assert.equal(conditionStats([]).percent, '—')
  assert.equal(conditionStats([{ status: '人工排除', reason: ' ' }]).total, 1)
})
test('失败、缺证、冲突、停用及专项未选均不抬高覆盖率', async () => {
  const d = await file('故障响应时间不超过30分钟')
  const rules = projectRules(d.rows),
    rule = rules[0]
  const fail = { rule, status: '不符合要求' }
  function count(items, config = {}) {
    return conditionStats(matrix(d.rows, rules, config, items)).done
  }
  assert.equal(count([fail]), 1)
  for (const status of ['检查失败', '待人工确认', '证据不足'])
    assert.equal(count([fail, { rule, status }]), 0)
  assert.equal(count([fail, { rule: { ...rule, id: 'ai' }, ai: true, status: '符合要求' }]), 0)
  assert.equal(count([fail], { mode: '专项', category: '人员' }), 0)
  rule.enabled = false
  assert.equal(count([fail]), 0)
})
test('浏览器解析保留空行、表格、嵌入图片缺口与 UTF-16，增强解析对齐上传 ID', async () => {
  const d = await file('投标😀\n\n说明')
  assert.equal(d.units[1].status, 'blank')
  assert.equal(d.rows[0].end, 4)
  assert.notEqual(d.revision, (await file('投标😀')).revision)
  const word = await file(
    zipSync({
      'word/document.xml': strToU8(
        '<w:document xmlns:w="urn:w"><w:p/><w:p><w:drawing/></w:p><w:tbl><w:tr><w:tc><w:p><w:t>条款</w:t></w:p></w:tc></w:tr></w:tbl></w:document>'
      ),
    }),
    '文.docx'
  )
  assert.deepEqual(
    word.units.map((u) => u.status),
    ['blank', 'failed', 'ok']
  )
  assert.equal(word.units[2].kind, 'tableRow')
  word.id = 'new'
  replaceDocs([], [word])
  assert.equal(word.rows[0].docId, 'new')
  assert.equal(word.units[0].docId, 'new')
})
test('PDF 旋转后锚点、同页重复文本使用各自的 UTF-16 区间', () => {
  const view = { width: 200, height: 100, convertToViewportPoint: (x, y) => [y, x] }
  const lines = pdfLines(
    [10, 40].map((x) => ({ str: '4小时', width: 30, transform: [10, 0, 0, 10, x, 90] })),
    view
  )
  assert.equal(lines[0].text, '4小时4小时')
  assert.deepEqual(
    lines[0].boxes.map((b) => [b.start, b.end, b.x, b.y]),
    [
      [0, 3, 0.45, 0.1],
      [3, 6, 0.45, 0.4],
    ]
  )
})
