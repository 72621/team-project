import { clone, init, documentOf, split } from '../audit/run.js'
import { clauses } from '../audit/parse.js'
import { invalidate, initialAI } from '../audit/ai.js'
import { applicableRules, clauseKey, coverageVersion, projectRules } from '../audit/coverage.js'
import { sourceKey } from '../audit/phase3/coverageStats.js'
import { api } from '../browser.js'

export const roles = ['方案经理', '产品', '网络', '交付', '法务']
export const headings = [
  '需求理解',
  '总体架构',
  '产品与资费配置',
  '交付实施计划',
  '服务保障',
  '同类案例',
  '报价框架',
  '风险与合规',
]
export const locked = (a) => ['running', 'queued', 'paused'].includes(a.ai?.job?.state)
export const tenderDocs = (docs) => docs.filter((d) => d.kind === '招标文件')
export const asText = (docs) => docs.flatMap((d) => d.rows.map((r) => r.text)).join('\n')
const ids = (docs) => JSON.stringify(docs.map((d) => [d.id, d.kind]))
export function prepare(p) {
  p.audit2 ??= init(p)
  p.brief ??= {
    scale: '',
    products: '',
    budget: '',
    outline: headings.join('\n'),
    template: '标准方案',
    materials: [],
  }
  p.editions ??= []
  return p.audit2
}

// Keep only decisions bound to documents still present with the same revision.
function retainDecisions(config, before, after) {
  const old = new Map(tenderDocs(before).map((d) => [d.id, d]))
  const retained = tenderDocs(after).filter(
    (d) => old.has(d.id) && old.get(d.id).revision === d.revision
  )
  if (retained.length === old.size) return
  const { tender } = split(retained)
  const rows = new Map(tender.map((row) => [sourceKey(row), row.text]))
  config.extraScores = (config.extraScores || []).filter((x) => rows.get(x.key) === x.source.text)
  const keys = new Set(tender.flatMap((row) => clauses(row).map((_, i) => clauseKey(row, i))))
  config.dispositions = Object.fromEntries(
    Object.entries(config.dispositions || {}).filter(([key]) => keys.has(key))
  )
  config.dispositionHistory = (config.dispositionHistory || []).filter((item) => keys.has(item.key))
}

// Use the same invalidation path for uploaded, generated, restored and edited documents.
export function changeDocs(p, docs, reason) {
  const a = (p.audit2 ??= init(p))
  if (locked(a)) throw Error('请先结束核验任务再修改文稿')
  const revisions = (files) => JSON.stringify(tenderDocs(files).map((d) => [d.id, d.revision]))
  const changed = revisions(a.docs) !== revisions(docs)
  if (reason) {
    a.archive ??= []
    a.archive.push({ at: Date.now(), reason, docs: a.docs })
  }
  a.ai ??= initialAI()
  invalidate(a.ai, a.docs, docs)
  a.task = null
  a.dirty = true
  if (changed) {
    a.step = 0
    a.interpretation = null
    retainDecisions(a.config, a.docs, docs)
  }
  a.docs = docs
  const { tender, bid } = split(docs)
  a.rules =
    changed || !a.rules.length || a.coverageVersion !== coverageVersion
      ? projectRules(tender, a.rules, bid)
      : applicableRules(tender, a.rules, bid)
  a.coverageVersion = coverageVersion
  if (reason) {
    a.step = 0
    p.quickAudit = false
    p.tender = asText(tenderDocs(docs))
    p.bid = asText(docs.filter((d) => d.kind !== '招标文件'))
  }
}

export function businessInput(p) {
  const { materials, ...rest } = p.brief
  return JSON.stringify([
    p.name,
    p.industry,
    p.context,
    rest,
    materials.map((m) => m.id || m.text),
    ids(tenderDocs(p.audit2.docs)),
  ])
}
export function extractPlan(p) {
  const { tender } = split(p.audit2.docs)
  const rows = [...tender]
  for (const [i, text] of (p.context || '').split(/\n/).entries()) {
    if (text.trim()) rows.push({ text, loc: '行 ' + (i + 1), file: '客户纪要' })
  }
  if (p.brief.products.trim())
    rows.push({ text: p.brief.products, file: '客户指定', loc: '必选产品' })
  const needs = rows.flatMap((row) => {
    const parts = clauses(row)
    return (parts.length ? parts : [{ part: row.text }]).map(({ part }) => {
      const kind = /报价|计价|单价|预算|费用|税率/.test(part)
        ? '报价'
        : /资费|套餐|带宽|产品|规格|设备|容量/.test(part)
          ? '资费配置'
          : /方案|架构|实施|交付|服务保障/.test(part)
            ? '解决方案'
            : '需求应答'
      return {
        kind,
        text: part,
        original: row.text,
        loc: row.file + ' · ' + row.loc,
        title:
          part
            .replace(/^[★*\d.、\s]+/, '')
            .split(/[，：。]/)[0]
            .slice(0, 24) || kind,
        enabled: true,
      }
    })
  })
  if (!needs.length) throw Error('请导入招标文件或输入客户需求')
  return { basis: businessInput(p), needs }
}

export function copyOf(plan) {
  return JSON.stringify([plan.basis, plan.needs])
}
export const outdated = (p) =>
  !p.review || p.review.basis !== businessInput(p) || p.proposal?.basis !== copyOf(p.review)
export async function compose(p, kb, semantic = false) {
  const review = p.review
  if (!review || review.basis !== businessInput(p)) throw Error('资料已变化，请重新拆解并确认需求')
  const basis = copyOf(review)
  const approved = review.needs.filter((r) => r.enabled)
  if (!approved.length || approved.some((r) => !r.text.trim() || !r.title.trim()))
    throw Error('请至少保留一条有效需求，并填写所有入选项')
  const b = p.brief
  const order = b.outline
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  if (!order.length || order.length > 40 || order.some((t) => t.length > 180))
    throw Error('模板须为 1 至 40 个章节，每行一个标题，单行不超过 180 字')
  const result = await api('draft', {
    project: { demo: p.demo },
    kb: [...b.materials, ...kb.filter((k) => !!k.demo === !!p.demo)],
    approved,
    ai: semantic,
  })
  const where = (re) =>
    result.rows
      .flatMap((r, i) => (re.test(r.kind + r.text) ? ['应答 ' + (i + 1) + ' · ' + r.answer] : []))
      .join('\n')
  const summary = {
    需求理解: [
      p.industry + '行业',
      b.scale,
      b.products && '必选产品 ' + b.products,
      b.budget && '预算范围 ' + b.budget,
      approved
        .slice(0, 5)
        .map((r) => r.title)
        .join('、'),
    ]
      .filter(Boolean)
      .join('\n'),
    总体架构: result.intro,
    产品与资费配置: where(/资费配置|产品|套餐/) || '待产品部门核对规格、容量及适用资费。',
    交付实施计划:
      where(/交付|工期|验收|实施/) ||
      '建议按现场踏勘、试点验证、分批实施和验收移交组织交付，具体节点待确认。',
    服务保障:
      where(/售后|故障|响应时间|维保|质保/) || '待交付团队确认服务时间、工单升级机制与响应时限。',
    同类案例: where(/业绩|案例|同类合同/) || '待补充经授权的项目合同与验收证明。',
    报价框架: [
      '产品 / 规格 / 数量 / 单位 / 含税单价 / 税率 / 服务期 / 小计',
      b.products,
      where(/报价/),
      '折扣与总价待商务核定。预算不等于报价。',
    ]
      .filter(Boolean)
      .join('\n'),
    风险与合规:
      '请法务复核否决条款、保密要求及履约承诺。' +
      result.rows.filter((r) => !r.source).length +
      ' 项尚未匹配资料，报价、案例与证书需核对原件。',
  }
  const sections = order.map((title) => {
    const field = headings.find((h) => title.includes(h))
    return { title, context: b.template, text: field ? summary[field] : '待编写 · ' + title }
  })
  const answers = result.rows.map((r, i) => ({
    title: '应答 ' + (i + 1) + ' · ' + r.title,
    context: [
      r.kind + ' ｜ ' + r.loc,
      '原文：' + r.original,
      r.text !== r.original ? '核对要求：' + r.text : '',
      '引用：' + (r.source || '待补证'),
      r.evidence,
    ]
      .filter(Boolean)
      .join('\n'),
    text: r.kind === '报价' ? '请商务负责人核定价格、税率及服务期。' : r.answer,
  }))
  return {
    basis,
    method: result.method,
    parts: [...sections, ...answers],
    start: sections.length,
    at: Date.now(),
  }
}

export function edition(p, action, author = '方案经理') {
  if (!p.proposal) return
  p.editions.push({ action, author, at: Date.now(), doc: clone(p.proposal) })
}
export function sendBid(p) {
  if (outdated(p)) throw Error('需求或材料已变更，请重新生成并核对')
  const { parts, start } = p.proposal
  if (parts.some((x) => !x.text.trim())) throw Error('存在空白章节或应答，请先补齐')
  const tender = tenderDocs(p.audit2.docs)
  if (!tender.length) throw Error('请先提供正式招标文件，客户纪要不能代替招标标准')
  const text = parts
    .slice(start)
    .map((r, i) => i + 1 + '. ' + r.text)
    .join('\n')
  const doc = documentOf('投标文件', text, '逐条应答-V' + (p.editions.length + 1) + '.txt')
  changeDocs(p, [...p.audit2.docs.filter((d) => d.kind !== '投标文件'), doc], '送检前工作稿')
  edition(p, '送检逐条应答')
}
export function revise(p, doc, text, author) {
  if (!text.trim() || !author.trim()) throw Error('请填写修订人和正文')
  if (!p.audit2.docs.includes(doc) || doc.kind === '招标文件') throw Error('请重新选择投标文件')
  const copy = documentOf(
    doc.kind,
    text,
    doc.name.replace(/(?:-修订\d+)?\.[^.]+$/, '') +
      '-修订' +
      ((p.audit2.archive?.length || 0) + 1) +
      '.txt'
  )
  copy.warnings = [...doc.warnings]
  changeDocs(
    p,
    p.audit2.docs.map((d) => (d === doc ? copy : d)),
    author + ' 修订前 · ' + doc.name
  )
  return copy
}
