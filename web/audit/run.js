import { includeStandards } from './standards.js'
import { coverageSnapshot } from './phase3/coverageStats.js'
import { opportunitySnapshot } from './phase3/opportunities.js'
import { documentRows } from './clean.js'
import { addAI, signature as documentSignature } from './ai.js'
import { matrix } from './coverage.js'
import { pending } from './metrics.js'
import { api } from '../browser.js'
export const clone = (x) => JSON.parse(JSON.stringify(x))
export function documentOf(kind, text, name = kind + '.txt') {
  return {
    id: crypto.randomUUID(),
    kind,
    name,
    warnings: [],
    rows: text
      .split(/\r?\n/)
      .map((text, i) => ({ file: name, kind, text, page: null, loc: '行 ' + (i + 1), chapter: '' }))
      .filter((r) => r.text.trim()),
  }
}
export function init(project) {
  return {
    step: 0,
    docs: [
      project.tender && documentOf('招标文件', project.tender),
      project.bid && documentOf('投标文件', project.bid),
    ].filter(Boolean),
    rules: [],
    config: { mode: '全量', category: '资格' },
    runs: [],
  }
}
const missing = (rule, reason) => ({
  rule,
  key: 'failed/' + rule.id,
  title: rule.name,
  category: '文字质量',
  level: '高',
  status: '检查失败',
  reason,
  advice: '核对输入后重试',
  impact: '未完成核验',
  evidence: [],
  review: '',
})
function legacyRule(source, i) {
  return {
    name: source.text.slice(0, 36),
    id: 'base/' + i,
    fields: source.text.slice(0, 12),
    scope: '全部',
    note: '',
    category: '商务',
    priority: '常规',
    enabled: true,
    source,
    standard: source.text,
    origin: '招标',
    reference: source.file + ' ' + source.loc,
  }
}
export function split(docs) {
  const tender = [],
    bid = []
  for (const d of docs)
    for (const r of documentRows(d)) (d.kind === '招标文件' ? tender : bid).push(r)
  return { tender, bid }
}
export async function basic(tender, bid) {
  const text = (rows) => rows.map((r) => r.text.replace(/\r?\n/g, ' ')).join('\n')
  const a = await api('audit', { tender: text(tender), bid: text(bid) })
  return a.issues.map((x) => {
    const source = tender[x.req.line - 1] || {
      kind: '招标文件',
      file: '原版规则',
      text: x.req.text,
      loc: x.req.loc,
    }
    const rule = legacyRule(source, x.req.line)
    const fatal = x.category === '废标风险'
    const category = fatal
      ? /否决|废标|投标无效|无效投标/.test(source.text)
        ? '废标项'
        : '负偏离'
      : x.category
    return {
      rule,
      key: x.key,
      title: x.title,
      category,
      level: x.level,
      status: x.doc ? '待人工确认' : '证据不足',
      reason: [x.why, x.extra].filter(Boolean).join(' · '),
      advice: x.fix,
      impact: '原版提示，须人工核对',
      review: '',
      evidence: [source, bid[x.doc?.line - 1]].filter(Boolean),
    }
  })
}
export function compare(old, items) {
  const result = { fixed: [], remain: [], unknown: [], added: [] }
  const match = (a, b) => a.key === b.key && a.rule.standard === b.rule.standard
  for (const x of old.filter(pending)) {
    const now = items.find((y) => match(x, y))
    const k =
      now?.status === '符合要求'
        ? 'fixed'
        : now && pending(now) && !['检查失败', '证据不足'].includes(now.status)
          ? 'remain'
          : 'unknown'
    result[k].push(x.title)
  }
  for (const x of items.filter(pending))
    if (!old.some((y) => match(x, y) && pending(y))) result.added.push(x.title)
  return result
}
export async function execute(state, plugins, progress = () => {}, stop = () => false) {
  const { engine, scorer } = plugins
  const start = performance.now()
  const { docs, runs, config } = state
  const rules = plugins.rules || state.rules
  const { tender, bid } = split(docs)
  const files = docs.map((d) => ({
    name: d.name,
    kind: d.kind,
    count: d.rows.length,
    warnings: d.rows.length ? d.warnings : [...d.warnings, '未取得正文'],
  }))
  const gaps = files.filter((f) => f.warnings.length)
  let carried = 0
  let items = [],
    scores = []
  if (!tender.length || !bid.length)
    throw Error('请提供可读的招标文件和投标材料，未识别的文件不能判定通过。')
  const primary = plugins.autoAI?.primary ? plugins.autoAI : null
  if (primary && primary.job.signature !== documentSignature(docs))
    throw Error('材料已变化，请重新核验')
  if (engine) {
    const done = new Set(primary?.results.map((x) => x.inputId))
    const covered = new Set(primary?.drafts.flatMap((d) => d.ruleIds))
    const selected = engine.select(rules, config).filter((r) => !covered.has(r.id))
    if (!selected.length && !plugins.autoAI?.results?.length) throw Error('请先启用适用规则')
    const signature = JSON.stringify([
      docs.map((d) => [d.id, d.kind, d.rows.length]),
      rules,
      config,
      [...covered],
    ])
    if (state.task?.signature !== signature)
      state.task = { signature, next: 0, items: [], elapsed: 0 }
    const task = state.task
    const prior = task.elapsed
    carried = prior
    for (let i = task.next; i < selected.length; i++) {
      if (stop()) return null
      const r = selected[i]
      try {
        const rows = await engine.check(r, bid, tender)
        if (!rows?.length) throw Error('引擎未返回可核实的结果')
        for (const x of rows)
          task.items.push({
            ...x,
            rule: x.rule ?? r,
            evidence: [
              ...new Set([x.rule?.source ?? r.source, ...(x.evidence || [])].filter(Boolean)),
            ],
          })
      } catch (e) {
        task.items.push(missing(r, e.message))
      }
      task.next = i + 1
      task.elapsed = prior + (performance.now() - start) / 1000
      if (i % 8 === 0 || i === selected.length - 1) {
        await progress(task.next, selected.length)
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
    if (stop()) return null
    items = clone(task.items)
    for (const draft of primary?.drafts || []) {
      if (done.has(draft.id)) continue
      const rule = rules.find((r) => r.id === draft.ruleIds[0])
      items.push({
        ...missing(rule, '在线核验或引文校验失败，请核实原文'),
        ruleIds: draft.ruleIds,
        evidence: [rule.source],
      })
    }
  } else items = await basic(tender, bid)
  if (scorer && !primary) scores = await scorer.score(tender, bid)
  addAI(plugins.autoAI ? { ...state, ai: plugins.autoAI } : state, items, scores)
  if (scorer && primary) {
    const linked = new Map()
    for (const item of items) {
      if (!item.ai) continue
      const key = scorer.scoreKey(item.rule.source)
      if (!linked.has(key)) linked.set(key, new Map())
      for (const e of item.evidence)
        if (e.kind !== '招标文件' && !e.hint) linked.get(key).set(e.id, e)
    }
    scores = scorer.score(tender, [], linked)
  }
  includeStandards(config, tender, scores)
  if (gaps.length) {
    for (const i of items)
      if (i.status === '符合要求') {
        i.status = '待人工确认'
        i.reason += '；解析不完整'
      }
    for (const s of scores) {
      s.value = null
      s.reason = '解析不完整，请人工核实'
    }
    for (const f of gaps)
      items.unshift(
        missing(
          { id: 'file/' + f.name, name: f.name, category: '解析', standard: f.name },
          f.warnings.join('；')
        )
      )
  }
  const previous = runs.at(-1)
  const diff =
    previous && engine?.diff && !gaps.length
      ? engine.diff(previous.items.filter(pending), items)
      : compare(previous?.items || [], items)
  // The shared engine returns stable keys. Reports use human-readable issue titles.
  if (previous && engine?.diff && !gaps.length) {
    const labels = new Map([...previous.items, ...items].map((x) => [x.key, x.title]))
    for (const group of Object.keys(diff)) {
      diff[group] = diff[group].map((key) => labels.get(key) ?? key)
    }
  }
  if (gaps.length && diff.fixed.length) {
    diff.unknown.push(...diff.fixed)
    diff.fixed = []
  }
  const duration = (performance.now() - start) / 1000 + carried
  const ai = plugins.autoAI || state.ai
  const run = clone({
    items,
    scores,
    files,
    coverage: matrix(tender, rules, config, items),
    diff,
    rules: [...rules, ...items.filter((i) => i.ai && !i.ruleIds).map((i) => i.rule)],
    ai: items.some((i) => i.ai || i.aiSupport)
      ? { mode: ai.job.mode, stats: ai.job.stats, history: ai.history || [] }
      : null,
    config,
    date: Date.now(),
    duration: +duration.toFixed(3),
    engine: engine ? 'V2' : '原版六类规则',
    scoring: !!scorer,
  })
  run.phase3 = {
    ...opportunitySnapshot(run.scores, state.demo29 || {}),
    coverage: coverageSnapshot(docs, run.coverage, config),
    opportunitiesStale: !!gaps.length,
  }
  state.task = null
  return run
}
