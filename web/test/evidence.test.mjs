import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { zipSync, strToU8 } from 'fflate'
import { decode } from '../audit/input.js'
import { documentRows } from '../audit/clean.js'
import { sameRow } from '../audit/evidence.js'
import { projectRules } from '../audit/coverage.js'
import { initialAI } from '../audit/ai.js'
import { onlinePlan, onlineRules, verifyOnline } from '../audit/automatic.js'
import { init, execute, split } from '../audit/run.js'
import * as engine from '../audit/engine.js'
import * as scorer from '../audit/score.js'

const row = (text, i) => ({ kind: '投标文件', file: '应答.docx', loc: '段落 ' + (i + 1), text })
const staff = { mode: '专项', category: '人员' }

test('项目人员采用实际岗位和证明章节，不把审批动作、索引或脱敏规则当姓名', () => {
  const raw = [
    '采购人员应当回避。',
    '供应商承担人员伤亡损失。',
    '平台支持SSL证书有效期监控。',
    '拟投入本项目的项目负责人具有高级工程师（与通信信息类或信息',
    '系统类相关）证书的得2分，没有不得分。',
    '其他人员中（除项目负责人外）具有中级工程师',
    '（与通信信息类相关）证书的，每提供一个',
    '10分',
    '- 2 -',
    '人证书的得1分；具有高级工程师（与通信信息类',
    '相关）证书的，每人得2分。本项最高得8',
    '分。',
  ].map((text, i) => ({
    text,
    file: '要求.pdf',
    page: i < 8 ? 1 : 2,
    loc: '行' + i,
    boxes: [{ x: 0.3 }],
  }))
  const tender = documentRows({ kind: '招标文件', rows: raw })
  const bid = [
    '报告经技术负责人审核、项目经理批准后，报送建设单位。',
    '批准后由设计单位出具图纸。',
    '项目经理组织攻关，人员协调。',
    '查询识别失败时改用手工录入。',
    '人员姓名 | 保留姓氏，名字以星号替代 | 示例',
    '序号 | 姓名 | 职称 | 在本项目中任职',
    '1 | | |',
    '项目负责人',
    '高级工程师（传输与接入）及社保证明',
    '项目服务团队成员',
    '中级工程师（交换技术）及社保证明',
    '其他章节',
    '设备证书',
  ].map(row)
  const rules = engine.select(projectRules(tender, [], bid), staff)
  assert.equal(rules.length, 2)
  assert.equal(rules[0].source.originals.length, 2)
  assert.match(rules[1].standard, /本项最高得8分/)
  assert.equal(rules[1].source.originals.length, 5)
  for (const [i, r] of rules.entries()) {
    const hits = engine.check(r, bid, tender)
    assert.equal(hits.length, 1)
    assert.equal(hits[0].status, '证据不足')
    const expected = [bid[7 + i * 2], bid[8 + i * 2], bid[5]]
    assert.deepEqual(hits[0].evidence.slice(1), expected)
    const rating = scorer.assess(r.source, bid)
    assert.equal(rating.value, null)
    assert.deepEqual(rating.evidence, expected)
  }
})

test('实名表格及独立证书按姓名、岗位核验，其他人员的证书不能替代', () => {
  const rule = {
    name: '项目经理资格',
    category: '人员',
    standard: '项目负责人须具有高级工程师证书',
  }
  const rows = [
    '序号 | 姓名 | 岗位 | 职称',
    '1 | 李明 | 项目负责人 | 中级工程师',
    '2 | 王强 | 技术人员 | 高级工程师',
  ].map((text, i) => ({ ...row(text, i), loc: '表 3 · 第 ' + (i + 1) + ' 行' }))
  const [item] = engine.check(rule, rows)
  assert.equal(item.status, '不符合要求')
  assert.deepEqual(item.evidence, [rows[1]])
  assert.equal(
    engine.check(rule, [...rows, row('持证人：李明，高级工程师证书', 4)])[0].status,
    '符合要求'
  )
  assert.equal(
    engine.check(rule, ['项目经理：李明', '证书备注：李明负责收取高级工程师证书'].map(row))[0]
      .status,
    '证据不足'
  )
})

test('Word 数字样式、目录、偏离表和列错配：只用投标列，仍可回到完整原行', async () => {
  globalThis.DOMParser = DOMParser
  const p = (s, id = '') =>
    '<w:p><w:pPr><w:pStyle w:val="' + id + '"/></w:pPr><w:r><w:t>' + s + '</w:t></w:r></w:p>'
  const table = (rows) =>
    '<w:tbl>' +
    rows
      .map((cells) => '<w:tr>' + cells.map((c) => '<w:tc>' + p(c) + '</w:tc>').join('') + '</w:tr>')
      .join('') +
    '</w:tbl>'
  const xml =
    '<w:document xmlns:w="urn:test"><w:body>' +
    p('质保期 55', '34') +
    table([
      ['类别', '评分细则', '投标文件章节位置'],
      ['质保', '质保期3年', '见第七章'],
    ]) +
    p('商务部分', '2') +
    p('响应表', '3') +
    table([
      ['序号', '名称', '招标规格', '投标规格', '偏离'],
      ['1', '质保期', '3年', '2年', '符合'],
      ['2', '带宽', '1Gbps', '', '符合'],
    ]) +
    p('附注') +
    '</w:body></w:document>'
  const styles =
    '<w:styles xmlns:w="urn:test">' +
    ['heading 1', 'heading 2', 'toc 1']
      .map(
        (name, i) =>
          '<w:style w:styleId="' + [2, 3, 34][i] + '"><w:name w:val="' + name + '"/></w:style>'
      )
      .join('') +
    '</w:styles>'
  const bytes = zipSync({ 'word/document.xml': strToU8(xml), 'word/styles.xml': strToU8(styles) })
  const doc = await decode(new File([bytes], '答复.docx'), '投标文件')
  const bid = documentRows(doc)
  assert.deepEqual(
    bid.map((r) => r.text),
    ['商务部分', '响应表', '质保期：2年', '附注']
  )
  assert.equal(bid.at(-1).chapter, '商务部分 / 响应表')
  assert.ok(doc.rows.some((r) => sameRow(r, bid[2]) && r.text.includes('3年')))
  assert.equal(
    engine.check({ name: '质保期', standard: '质保期不少于3年' }, bid)[0].status,
    '不符合要求'
  )
  assert.equal(engine.check({ name: '带宽', standard: '带宽至少1Gbps' }, bid)[0].status, '证据不足')
})

test('在线为默认，按已选原文合并请求，授权不落盘，引用可定位，报告不重复追加全局规则结果', async () => {
  const a = init({
    tender: '★设备需支持IPv6，否则投标无效。',
    bid: '设备不支持IPv6。\n本项目培训方案',
  })
  a.ai = initialAI()
  assert.equal(a.ai.config.mode, 'online')
  const { tender, bid } = split(a.docs)
  a.rules = projectRules(tender, [], bid)
  const rules = onlineRules(a.rules)
  const plan = onlinePlan(a.docs, engine.select(rules))
  assert.equal(plan.length, 1)
  assert.ok(plan[0].ruleIds.length >= 2)
  let calls = 0
  const request = async (path, body) => {
    calls++
    if (body) {
      assert.equal(body.config.authorize, true)
      assert.equal(body.stage, 'verify')
      return { id: 'job' }
    }
    return {
      state: 'done',
      items: [
        {
          inputId: plan[0].id,
          candidates: ['B1'],
          decision: {
            status: '不符合要求',
            reason: '未支持',
            evidenceIds: ['B1'],
            quotes: { B1: '不支持IPv6' },
          },
        },
      ],
    }
  }
  await assert.rejects(
    verifyOnline(a, plan, () => {}, null, request),
    /授权/
  )
  assert.equal(calls, 0)
  const online = { ...a, ai: { config: { ...a.ai.config, authorize: true } } }
  const autoAI = await verifyOnline(online, plan, () => {}, null, request)
  assert.equal(calls, 2)
  const run = await execute(a, { engine, scorer, autoAI, rules })
  const hits = run.items.filter((x) => x.ai)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].evidence[1].quote, '不支持IPv6')
  assert.equal(hits[0].evidence[1].loc, '行 1')
  assert.equal(run.coverage[0].status, '不符合要求')
  assert.ok(!JSON.stringify(run).includes('authorize'))
  assert.ok(!a.ai.config.authorize)
})
