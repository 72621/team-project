import { documentRows } from './clean.js'
import { scoreKey } from './score.js'
import { personnelEvidence, personnelRole, personnelTopic } from './personnel.js'
export async function api(path, data) {
  if (import.meta.env?.VITE_STATIC_DEMO === 'true')
    throw Error('静态演示仅支持浏览器本地功能。使用 AI 或多人协作需启动配套后端。')
  const response = await fetch(
    '/ai/' + path,
    data === undefined
      ? {}
      : data instanceof FormData
        ? { method: 'POST', headers: { 'X-BZT': 'workspace' }, body: data }
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-BZT': 'workspace' },
            body: JSON.stringify(data),
          }
  )
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('增强服务未连接。请使用本机 AI 服务启动工作台，基础质检可继续使用。')
  const body = await response.json()
  if (!response.ok)
    throw Error(typeof body.detail === 'string' ? body.detail : '请求无效，请核对条款及评分公式')
  return body
}
export const defaultModels = { online: 'deepseek-flash', local: 'qwen3.5:4b' }
export function initialAI(mode = 'online') {
  return {
    config: {
      mode,
      model: defaultModels[mode] || '',
      concurrency: 1,
      retries: 1,
      vectors: true,
      timeout: 90,
      inputPrice: 0,
      outputPrice: 0,
    },
    drafts: [],
    results: [],
    history: [],
    job: null,
  }
}
export function blocks(docs) {
  const tender = [],
    bid = []
  for (const doc of docs) {
    const target = doc.kind === '招标文件' ? tender : bid
    for (const row of documentRows(doc)) {
      const parts = row.text.match(/[\s\S]{1,900}/gu) || []
      for (const [j, text] of parts.entries()) {
        target.push({
          ...row,
          text,
          loc: row.loc + (parts.length > 1 ? ' · 片段 ' + (j + 1) : ''),
          id: (target === tender ? 'T' : 'B') + (target.length + 1),
        })
      }
    }
  }
  return { tender, bid }
}
// Old B-numbers may point at different rows after removing index tables.
export const signature = (docs) => JSON.stringify([2, docs.map((d) => [d.id, d.kind, d.revision])])
export function invalidate(ai, oldDocs, docs) {
  if (!ai) return
  const tender = (ds) => signature(ds.filter((d) => d.kind === '招标文件'))
  if (tender(oldDocs) !== tender(docs)) ai.drafts = []
  ai.needsReview = !!ai.drafts.length && !!ai.results.length
  ai.results = []
  ai.job = null
}
export function review(item, status, reason, ids) {
  if (!reason.trim()) throw Error('请填写人工复核依据')
  if (!ids.length && ['符合要求', '不符合要求'].includes(status))
    throw Error('请引用至少一项投标证据')
  if (ids.some((id) => !item.candidates.includes(id))) throw Error('引用超出候选范围')
  return { status, reason: reason.trim(), evidenceIds: [...ids], time: Date.now() }
}
// Manual suggestions supplement the report. Online primary checks bind to selected rules.
export function addAI(state, items, scores) {
  const ai = state.ai
  if (
    !ai?.results.length ||
    ai.job?.signature !== signature(state.docs) ||
    ai.job?.state !== 'done' ||
    (!ai.primary && state.config.mode !== '全量')
  )
    return
  const { tender, bid } = blocks(state.docs)
  const sources = new Map([...tender, ...bid].map((b) => [b.id, b]))
  const roles = new Map()
  for (const x of ai.results) {
    const draft = ai.drafts.find((d) => d.id === x.inputId)
    if (!draft || (!draft.confirmed && !ai.automatic)) continue
    const source = sources.get(draft.sourceId)
    if (!source?.text.includes(draft.quote)) continue
    const manual = x.review
    const verdict = manual || x.decision
    const evidence = verdict.evidenceIds
      .filter((id) => x.candidates.includes(id) && id.startsWith('B'))
      .map((id) => {
        const row = sources.get(id)
        const quote = verdict.quotes?.[id]
        if (ai.primary && (!quote?.trim() || !row?.text.includes(quote))) return null
        return quote && row?.text.includes(quote) ? { ...row, quote } : row
      })
      .filter(Boolean)
    let status = verdict.status
    if (!manual && status === '符合要求') status = '待人工确认'
    if (!evidence.length && status !== '待人工确认') status = '证据不足'
    let reason = verdict.reason
    if (ai.primary && personnelTopic(draft.quote)) {
      const role = personnelRole(draft.quote)
      if (!roles.has(role)) roles.set(role, personnelEvidence(bid, role))
      const found = roles.get(role)
      if (!found.people.size && !evidence.some((e) => e.scan && !e.headingLevel)) {
        const hints = found.evidence.filter((e) => !evidence.some((b) => b.id === e.id))
        evidence.unshift(...hints.map((e) => ({ ...e, hint: true })))
        status = '证据不足'
        reason = role + '姓名、岗位与本人证明未能对应，请核对人员表及附件。' + reason
      }
    }
    const bound = ai.primary && state.rules.find((r) => r.id === draft.ruleIds?.[0])
    const rule = bound || {
      id: 'ai/' + draft.id,
      origin: '自定义',
      name: draft.name,
      category: draft.formula.kind === '不计分' ? '技术' : '评分',
      priority: draft.veto ? '必查' : '重点',
      enabled: true,
      scope: '全部',
      fields: draft.conditions.join(','),
      standard: draft.quote,
      reference: source.file + ' ' + source.loc,
      note: 'AI 辅助核验',
      source,
    }
    if (ai.automatic && status === '不符合要求') {
      const duplicate = items.find(
        (i) =>
          !i.ai &&
          i.status === status &&
          i.rule.name === draft.name &&
          i.rule.source?.file === source.file &&
          i.rule.source.loc === source.loc &&
          i.rule.source.text === draft.quote &&
          evidence.length &&
          evidence.every((e) =>
            i.evidence.some((r) => r.file === e.file && r.loc === e.loc && r.text === e.text)
          )
      )
      if (duplicate) {
        duplicate.reason += '。AI 建议（待复核） · ' + verdict.reason
        duplicate.advice = [duplicate.advice, verdict.advice].filter(Boolean).join('。')
        duplicate.aiSupport = { draft, decision: verdict }
        continue
      }
    }
    items.push({
      key: JSON.stringify([
        'AI',
        draft.quote,
        draft.conditions,
        draft.logic,
        draft.proof,
        draft.exception,
        draft.formula,
        source.chapter,
        draft.id,
      ]),
      title:
        'AI · ' +
        (bound ? draft.quote.slice(0, 36) + (draft.quote.length > 36 ? '…' : '') : draft.name),
      rule,
      ...(bound ? { ruleIds: draft.ruleIds, key: JSON.stringify(['online', bound.id]) } : {}),
      category:
        draft.veto && !ai.automatic ? '废标项' : rule.category === '评分' ? '最高分档' : '负偏离',
      status,
      level: status === '符合要求' ? '低' : draft.veto ? '高' : '中',
      reason,
      advice: x.decision.advice || '请核对原文',
      impact: manual ? '人工已复核' : 'AI 建议，需人工核实',
      evidence: [source, ...evidence],
      review: manual ? '人工复核' : '',
      ai: { draft, decision: x.decision, review: manual, history: x.history },
    })
    if (!ai.automatic && x.score && !/报价|基准价|价格分/.test(draft.quote)) {
      const same = scores.find(
        (s) =>
          scoreKey(s.source) === scoreKey(source) ||
          (s.source.file === source.file &&
            s.source.loc === source.loc &&
            s.source.docId === source.docId)
      )
      const candidate = {
        ...x.score,
        name: draft.name,
        source,
        evidence,
        reason: 'AI 评分建议 · ' + verdict.reason,
        advice: x.decision.advice,
        range: x.score.range || '',
      }
      if (
        !manual ||
        manual.status !== x.decision.status ||
        JSON.stringify(manual.evidenceIds) !== JSON.stringify(x.decision.evidenceIds) ||
        !evidence.length
      )
        candidate.value = null
      if (!same) scores.push(candidate)
      else if (
        !same.needsProof &&
        same.value == null &&
        same.max === candidate.max &&
        candidate.value != null
      )
        Object.assign(same, candidate)
    }
  }
}
