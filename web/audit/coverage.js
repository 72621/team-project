import { sourceKey } from './phase3/coverageStats.js'
import { builtins, clauses, extract, custom, conditionText } from './parse.js'
import { select } from './engine.js'

export const coverageVersion = 3

// Positive evidence is required for a project-specific default. Manually enabled
// rules, library rules and user edits retain their own execution settings.
const triggers = [
  [/固定格式/, /固定格式|模板|按.*格式|范本/],
  [/资格审查/, /资格审查|投标人资格/],
  [/企业资格/, /企业资质|营业执照|企业资格/],
  [/财务/, /财务|审计报告/],
  [/企业信誉/, /信誉|信用|失信/],
  [/信誉查询/, /信用中国|信誉查询|查询时间/],
  [/网页显示/, /网页显示|网页日期/],
  [/PDF打印/, /打印时间|打印日期/],
  [/查询报告/, /报告生成|生成日期/],
  [/工期/, /工期|交付|完工|交货期/],
  [/质保期/, /质保|保修/],
  [/服务期限/, /服务期/],
  [/付款/, /付款|支付/],
  [/投标文件时间/, /投标截止|开标时间|落款日期/],
  [/商务要求/, /商务|工期|交付|付款|质保|保修|合同|服务期/],
  [/评标|评分|最高分档/, /\d+分(?!钟|贝)/],
  [/逐点响应/, /逐点|逐条|偏离表/],
  [/一级标题/, /一级标题|章节标题/],
  [/证明材料/, /证明材料|须提供.*证明/],
  [/设备品牌/, /品牌|型号/],
  [/设备数量/, /设备数量|设备共/],
  [/检测报告型号/, /检测报告.*型号|型号.*检测报告/],
  [/检测报告参数/, /检测报告.*参数|参数.*检测报告/],
  [/检测报告/, /检测报告|检验报告/],
  [/技术参数|技术应答/, /技术参数|带宽|时延|功耗|吞吐量|延迟|内存/],
  [/质量保证/, /质量保证|质量保障/],
  [/针对性/, /项目名称|针对本项目/],
]
export function projectRules(tender, previous = [], bid = []) {
  const old = new Map(previous.map((r) => [r.id, r]))
  const extracted = extract(tender).map((r) => {
    const prior = old.get(r.id)
    if (!prior) return r
    if (prior.conflict !== r.conflict) {
      if (!(prior.version > 1 || prior.manual)) return r
      return {
        ...prior,
        source: r.source,
        sources: r.sources,
        enabled: false,
        confirmed: false,
        conflict: r.conflict || '澄清依据已变化，请重新确认',
      }
    }
    return {
      ...prior,
      standard: prior.version > 1 ? prior.standard : r.standard,
      source: r.source,
      sources: r.sources,
      reference: prior.version > 1 ? prior.reference : r.reference,
    }
  })
  // Re-segmentation can retire an edited ID. Keep the previous decision
  // available for review without silently executing it on different text.
  const ids = new Set(extracted.map((r) => r.id))
  const retired = previous
    .filter(
      (r) =>
        r.origin === '招标' &&
        !ids.has(r.id) &&
        (r.version > 1 || r.manual || r.confirmed || r.retired)
    )
    .map((r) => ({
      ...r,
      retired: true,
      enabled: false,
      confirmed: false,
      conflict: '原审查条件已变化，请重新核对',
    }))
  const kept = previous
    .filter((r) => r.origin !== '招标')
    .map((r) => {
      if (
        !r.supplement ||
        tender.some((row) => sourceKey(row) === sourceKey(r.source) && row.text === r.source.text)
      )
        return r
      return { ...r, enabled: false, confirmed: false, conflict: '补录条件来源已变化，请重新核对' }
    })
  return applicableRules(
    tender,
    [...extracted, ...retired, ...(previous.length ? kept : builtins())],
    bid
  )
}
export function applicableRules(tender, rules, bid) {
  const text = tender.map((r) => r.text.normalize('NFKC').replace(/\s+/g, '')).join('\n')
  const offers = bid.map((r) => r.text.normalize('NFKC').replace(/\s+/g, ''))
  return rules.map((r) => {
    if (
      r.origin !== '内置' ||
      !r.id.startsWith('builtin-') ||
      r.manual ||
      r.version > 1 ||
      r.standard !== r.name ||
      (!r.enabled && !r.applicability)
    )
      return r
    // Extracted personnel clauses already check the role, count, credential and dates together.
    // Do not expand each of the six generic defaults over the same set of people again.
    if (r.category === '人员')
      return {
        ...r,
        enabled: false,
        applicability: rules.some((x) => x.origin === '招标' && x.category === '人员' && !x.retired)
          ? '按招标人员条款逐项核验，可手动追加'
          : '未找到人员资质要求，可手动启用',
      }
    const pattern = triggers.find(([name]) => name.test(r.name))?.[1]
    const applicable = r.category === '文字' || !!pattern?.test(text)
    const cross = /一致性/.test(r.name)
    const repeated = cross && pattern && offers.filter((line) => pattern.test(line)).length >= 2
    const optional = cross && !repeated && !/一致|跨册|口径/.test(text)
    const enabled = applicable && !optional
    return {
      ...r,
      enabled,
      applicability: enabled
        ? r.category === '文字'
          ? '通用文字检查'
          : '招标原文已命中'
        : applicable
          ? '未发现多处承诺，可手动启用'
          : '未找到招标依据，可手动启用',
    }
  })
}

export function supplement(entry, field) {
  const { part, row } = entry
  const name = field.trim()
  if (!name) throw Error('请指定检查字段')
  return {
    ...custom(part),
    name,
    fields: name,
    category: '技术',
    source: row,
    reference: row.file + ' · ' + row.loc,
    enabled: true,
    supplement: true,
  }
}

export function clauseKey(row, index) {
  return row.rowId
    ? JSON.stringify([sourceKey(row), row.text, index])
    : JSON.stringify([row.file, row.loc, row.text, index])
}

export function matrix(tender, rules, config, items) {
  const active = new Set(select(rules, config).map((r) => r.id))
  const byId = new Map(rules.map((r) => [r.id, r]))
  const results = new Map()
  const suggestions = new Map()
  const conflicts = new Map()
  for (const item of items || []) {
    if (item.ai && item.rule.source) {
      const k = sourceKey(item.rule.source)
      if (!suggestions.has(k)) suggestions.set(k, [])
      suggestions.get(k).push(item)
    }
    for (const id of item.ruleIds || [item.rule.id]) {
      if (!results.has(id)) results.set(id, [])
      results.get(id).push(item)
    }
    if (item.rule.origin === '内置' && item.rule.source && item.status === '不符合要求') {
      const key = sourceKey(item.rule.source)
      if (!conflicts.has(key)) conflicts.set(key, [])
      conflicts.get(key).push(item)
    }
  }
  return tender.flatMap((row) =>
    clauses(row).map(({ part, definitions }, index) => {
      const key = clauseKey(row, index)
      const decision = config.dispositions?.[key]
      const links = definitions.map((d) => byId.get(d.id)).filter(Boolean)
      if (decision?.ruleId && byId.has(decision.ruleId)) links.push(byId.get(decision.ruleId))
      const enabled = links.filter((r) => active.has(r.id))
      const hits = enabled.flatMap((r) => results.get(r.id) || [])
      // A bound cross-volume conflict must not leave the source row green.
      // For a compound row the engine binds the entire row, not a particular part.
      const related = (conflicts.get(sourceKey(row)) || []).filter(
        (i) =>
          part === row.text ||
          !i.slot ||
          i.slot === '主体' ||
          hits.some((hit) => hit.slot === i.slot)
      )
      const direct = related.filter(
        (i) => part === row.text || (i.slot !== '主体' && hits.some((hit) => hit.slot === i.slot))
      )
      hits.push(...direct)
      const excluded = !links.length && decision?.reason?.trim()
      let complete =
        enabled.length > 0 && enabled.length === links.length && links.length >= definitions.length
      let status = '待核实'
      if (excluded) status = '人工排除'
      else if (!links.length) status = '未识别'
      else if (hits.some((i) => i.status === '不符合要求')) status = '不符合要求'
      else if (links.some((r) => r.conflict && !r.confirmed)) status = '澄清待确认'
      else if (!complete) status = '未全部启用'
      else if (!items) status = '已配置'
      else if (enabled.every((r) => results.get(r.id)?.every((i) => i.status === '符合要求')))
        status = related.length ? '待核实' : '符合要求'
      const hints = excluded
        ? []
        : (suggestions.get(sourceKey(row)) || []).filter(
            (i) => part === row.text || part.includes(i.rule.standard)
          )
      if (hints.length) {
        hits.push(...hints)
        if (
          ['符合要求', '未识别', '待核实'].includes(status) &&
          hints.some((i) => i.status !== '符合要求')
        )
          status = '待人工确认'
      }
      const unresolved = links.some((r) => r.conflict && !r.confirmed)
      if (
        unresolved ||
        (items &&
          enabled.some((r) => {
            const checks = results.get(r.id)
            return (
              !checks?.length || checks.some((i) => !['符合要求', '不符合要求'].includes(i.status))
            )
          }))
      )
        complete = false
      if (
        hints.some(
          (i) =>
            !['符合要求', '不符合要求'].includes(i.status) ||
            hits.some((h) => !h.ai && h.status !== i.status)
        )
      ) {
        complete = false
        status = '待人工确认'
      }
      const locations = [
        ...new Map(
          hits
            .flatMap((i) => i.evidence || [])
            .filter((r) => r.kind !== '招标文件')
            .map((r) => [sourceKey(r), r])
        ).values(),
      ]
      return {
        key,
        ruleIds: links.map((r) => r.id),
        required: links.some((r) => r.priority === '必查'),
        scoring: links.some((r) => r.category === '评分'),
        inScope: links.some((r) => config.category === '全部' || r.category === config.category),
        row,
        part,
        status,
        reason: excluded || (related.length && !direct.length ? '同一原文有其他检查异常' : ''),
        checks: [...new Set(hits)].map((i) => ({
          reason: (i.ai ? 'AI 建议 · ' : '') + i.reason,
          advice: i.advice,
          status: i.status,
        })),
        names: [...links.map((r) => r.name), ...direct.map((i) => i.rule.name)],
        complete,
        basis: JSON.stringify(
          links.map((r) => [r.name, conditionText(r.standard), r.scope, r.fields]).sort()
        ),
        evidence: locations.map((r) => r.file + ' · ' + r.loc),
        evidenceRows: locations,
      }
    })
  )
}
