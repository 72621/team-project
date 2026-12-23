import { test } from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../browser.js'
import {
  prepare,
  extractPlan,
  compose,
  outdated,
  sendBid,
  changeDocs,
  revise,
  asText,
} from '../proposal/flow.js'
import { merge, roomSource } from '../proposal/team.js'
import { documentOf, execute, split } from '../audit/run.js'
import { addStandard } from '../audit/standards.js'
import * as engine from '../audit/engine.js'
import * as scorer from '../audit/score.js'
import { tables } from '../audit/tables.js'
import { cloudProject } from '../audit/phase3/demo.js'
import { word } from '../files.js'
import { unzipSync, strFromU8 } from 'fflate'
import { fillTemplate } from '../proposal/template.js'
import { zipSync, strToU8 } from 'fflate'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'

function project() {
  const p = {
    name: '模拟验证',
    industry: '教育',
    context: '培训至少2场',
    tender: '故障响应时间不超过30分钟。',
    bid: '故障响应时间2小时。',
  }
  prepare(p)
  p.review = extractPlan(p)
  return p
}
test('纪要可单独起草，不能伪装成正式招标标准', async () => {
  const p = project()
  changeDocs(p, [])
  p.review = extractPlan(p)
  p.proposal = await compose(p, [])
  assert.equal(p.review.needs[0].loc, '客户纪要 · 行 1')
  assert.throws(() => sendBid(p), /正式招标/)
})
test('资料隔离、逐条采纳与重建时失效', async () => {
  const p = project()
  const kb = (await api('state')).kb
  p.review.needs[1].enabled = false
  p.proposal = await compose(p, kb)
  assert.equal(p.proposal.parts.length, 9)
  assert.match(p.proposal.parts.at(-1).context, /待补证/)
  p.brief.materials.push({ title: '内部手册', text: '故障响应时间20分钟。' })
  assert.equal(outdated(p), true)
  await assert.rejects(() => compose(p, kb), /资料已变化/)
  p.review = extractPlan(p)
  p.proposal = await compose(p, kb)
  assert.match(p.proposal.parts[p.proposal.start].context, /内部手册/)
  p.review.needs[0].text = '工期30天'
  assert.throws(() => sendBid(p), /变更/)
})
test('送检、改稿保留附件与上版快照，清除旧核验，重新检查', async () => {
  const p = project(),
    a = p.audit2
  const proof = documentOf('人员证明', '人员证明', '附件.txt')
  a.docs.push(proof)
  p.proposal = await compose(p, [])
  p.proposal.parts[p.proposal.start].text = '故障响应时间2小时'
  a.interpretation = { drafts: [] }
  sendBid(p)
  assert.ok(a.docs.includes(proof))
  const first = await execute(a, { engine, scorer })
  a.runs.push(first)
  const bid = a.docs.find((d) => d.kind === '投标文件')
  a.ai.results = [{ id: 'old' }]
  a.task = { signature: 'old' }
  revise(p, bid, '故障响应时间20分钟。', '交付')
  assert.deepEqual(a.ai.results, [])
  assert.equal(a.task, null)
  assert.deepEqual(a.interpretation, { drafts: [] })
  assert.equal(a.runs[0], first)
  assert.ok(a.archive.at(-1).docs.includes(bid))
  assert.match(asText(a.docs), /20分钟/)
  const second = await execute(a, { engine, scorer })
  assert.ok(second.diff.fixed.length)
  assert.equal(second.phase3.coverage.original.total, 1)
  changeDocs(p, [documentOf('招标文件', '质保期至少3年')])
  assert.equal(a.interpretation, null)
  assert.ok(outdated(p))
})
test('补录必须绑定原文、排除重复、不能自动加分，证据进入导出', async () => {
  const p = project(),
    a = p.audit2
  changeDocs(p, [
    ...a.docs,
    documentOf('招标文件', '实施方案由评委合议。\n企业业绩每个得2分，最高10分。', '评分.txt'),
  ])
  const [, r, t] = split(a.docs).tender
  addStandard(a.config, r, '实施方案', 8, '补遗二')
  assert.throws(() => addStandard(a.config, r, '重复项', 5, '同一条'), /补录/)
  assert.throws(() => addStandard(a.config, t, '企业业绩', 10, '同一条'), /重复/)
  const run = await execute(a, { engine, scorer })
  const s = run.scores.at(-1)
  assert.equal(s.value, null)
  assert.equal(s.max, 8)
  assert.equal(s.source.text, r.text)
  a.runs.push(run)
  assert.match(JSON.stringify(tables(p, run)), /补遗二/)
  changeDocs(p, [documentOf('招标文件', '新的文件')])
  assert.deepEqual(a.config.extraScores, [])
})
test('仅共享正文与引用，回收检查章节，导出可读 OOXML', async () => {
  const p = project()
  p.proposal = await compose(p, [])
  const doc = roomSource(p)
  assert.deepEqual(Object.keys(doc), ['title', 'parts'])
  doc.parts[0].text = '变更 & <核实>'
  const merged = merge(p.proposal, doc)
  assert.notEqual(p.proposal.parts[0].text, merged.parts[0].text)
  const data = await word({ name: p.name, ...merged }, 'proposal').arrayBuffer()
  const xml = strFromU8(unzipSync(new Uint8Array(data))['word/document.xml'])
  assert.match(
    new DOMParser().parseFromString(xml, 'application/xml').documentElement.textContent,
    /变更 & <核实>/
  )
  doc.parts.reverse()
  assert.throws(() => merge(p.proposal, doc), /章节/)
})
test('公司模板支持跨运行片段占位符，保留页眉与原段落样式', async () => {
  const p = project()
  p.proposal = await compose(p, [])
  const path = 'word/document.xml'
  const xml =
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>{{方案</w:t></w:r><w:r><w:t>正文}}</w:t></w:r></w:p><w:p><w:r><w:t>{{逐条应答}}</w:t></w:r></w:p></w:body></w:document>'
  const source = zipSync({ [path]: strToU8(xml), 'word/header1.xml': strToU8('页眉') })
  const result = unzipSync(
    fillTemplate(source, p.name, p.proposal, new DOMParser(), new XMLSerializer())
  )
  assert.equal(strFromU8(result['word/header1.xml']), '页眉')
  const output = strFromU8(result[path])
  assert.match(output, /需求理解/)
  assert.match(output, /故障响应时间/)
  assert.match(output, /<w:b\/>/)
  assert.doesNotMatch(output, /\{\{/)
})
test('正式执行链路生成云海材料提分与覆盖快照', async () => {
  const p = cloudProject()
  const run = await execute(p.audit2, { engine, scorer })
  assert.ok(run.phase3.opportunities.some((x) => x.kind === 'ready' && x.maxGain === 2))
  assert.ok(run.phase3.coverage.files.length)
})
