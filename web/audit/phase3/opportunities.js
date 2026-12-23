import { actual } from '../metrics.js'
import { readable, norm } from '../score.js'

export const labels = {
  ready: '现有材料可争取',
  missing: '补件后可争取',
  decision: '需要决策',
  gap: '客观差距',
  unknown: '暂无法判定',
}
const round = (n) => +n.toFixed(6)
export function difference(s) {
  const value = actual(s)
  return value === null ? null : round(s.max - value)
}
function date(value) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().startsWith(value)
  )
}
const anchor = (r) => readable(r) && r.docId && r.revision && r.rowId
const keyOf = (s) => s.scoreId || s.source?.scoreId || s.id

function qualify(asset, p) {
  const { company, type, amount } = asset
  const when = asset[p.dateField]
  if (!company || !type || !Number.isFinite(amount) || !date(when))
    return ['unknown', '主体、类型、金额或日期信息不完整', '按原件核对合同信息']
  const violations = []
  if (norm(company) !== norm(p.company)) violations.push('主体不符')
  if (norm(type) !== norm(p.type)) violations.push('项目类型不符')
  if (amount < p.minAmount) violations.push('金额不足')
  if (when < p.from || when > p.to) violations.push('日期超出范围')
  if (violations.length) return ['gap', violations.join('、'), '排除此合同，核对其他项目']
  const missing = []
  if (!anchor(asset.contract)) missing.push('合同原件')
  if (!anchor(asset.acceptance)) missing.push('验收证明')
  const reason = [
    company,
    type,
    amount + '万元',
    (p.dateField === 'accepted' ? '验收' : '签订') + when,
  ].join(' · ')
  return missing.length
    ? ['missing', reason + '，缺' + missing.join('、'), '补齐' + missing.join('、') + '并复核']
    : ['ready', reason + '，合同与验收材料齐全', '核对原件后列入业绩表并附证明']
}

// Attachments with conflicting metadata are never merged into a qualified contract.
function contracts(assets, p) {
  const map = new Map()
  const refs = new Map()
  for (const a of assets) {
    const id = norm(a.contractId)
    if (!id) continue
    if (!refs.has(id)) refs.set(id, new Set())
    for (const row of [a.contract, a.acceptance].filter(anchor))
      refs.get(id).add(JSON.stringify([row.docId, row.revision, row.rowId]))
    const prior = map.get(id)
    if (!prior) map.set(id, { ...a })
    else {
      if (
        ['company', 'type', 'amount', p.dateField, 'exclusiveGroup'].some((k) => prior[k] !== a[k])
      )
        prior.conflict = true
      for (const k of ['contract', 'acceptance']) if (!anchor(prior[k])) prior[k] = a[k]
    }
  }
  return { pool: map, refs }
}

function candidates(scores, { assets = [], policies = [] }) {
  const rows = []
  scores.forEach((s, index) => {
    const id = keyOf(s)
    const p = id && policies.find((x) => x.scoreId === id)
    const scoreId = id || 'snapshot/' + index
    function add(kind, reason, action, asset) {
      const key = norm(asset?.contractId)
      const evidence = (
        asset ? [asset.contract, asset.acceptance] : [s.source, ...(s.evidence || [])]
      ).filter(anchor)
      rows.push({
        id: JSON.stringify([scoreId, key]),
        scoreId,
        index,
        groupId: asset?.exclusiveGroup || key || scoreId,
        contractId: asset?.contractId,
        kind,
        reason,
        action,
        evidence,
        points: ['ready', 'missing'].includes(kind) ? p.points : null,
      })
    }
    if (
      difference(s) === null ||
      !s.evidence?.some(readable) ||
      !readable(s.source) ||
      /^AI 评分建议/.test(s.reason)
    ) {
      add(
        'unknown',
        s.max == null
          ? '未明确封顶'
          : !s.evidence?.some(readable)
            ? '未定位投标证据'
            : s.reason || '缺少已核实的计分依据',
        s.advice || '核对评分原文和证据'
      )
      return
    }
    if (!p) {
      add('decision', s.reason || '需人工确认可行性', s.advice || '核对资源和承诺后决定')
      return
    }
    if (
      (p.clause != null && norm(p.clause) !== norm(s.source.text)) ||
      !p.company ||
      !p.type ||
      !Number.isFinite(p.minAmount) ||
      !date(p.from) ||
      !date(p.to) ||
      p.from > p.to ||
      !['accepted', 'signed'].includes(p.dateField) ||
      !Number.isFinite(p.points) ||
      p.points <= 0 ||
      !Array.isArray(p.cited)
    ) {
      add('unknown', '条款已变更或资格条件、计分步长不完整', '核对原始公式及日期口径')
      return
    }
    const cited = new Set(p.cited.map(norm))
    const { pool, refs } = contracts(assets, p)
    if (
      [...cited].some(
        (k) => !pool.has(k) || pool.get(k).conflict || qualify(pool.get(k), p)[0] !== 'ready'
      ) ||
      Math.min(s.max, round(cited.size * p.points)) !== s.value
    ) {
      add('unknown', '已引用合同与原始分或证明不一致', '复核已引用材料后重新执行')
      return
    }
    const owners = new Map()
    for (const [key, asset] of pool) {
      for (const ref of refs.get(key) || []) {
        if (owners.has(ref) && owners.get(ref) !== key) {
          asset.conflict = true
          pool.get(owners.get(ref)).conflict = true
        }
        owners.set(ref, key)
      }
    }
    const groups = [...cited].map((k) => pool.get(k).exclusiveGroup).filter(Boolean)
    if (new Set(groups).size !== groups.length || [...cited].some((k) => pool.get(k).conflict)) {
      add('unknown', '已引用合同存在互斥或证明复用', '复核独立合同和验收文件')
      return
    }
    const occupied = new Set(groups)
    const before = rows.length
    for (const [key, a] of pool) {
      if (cited.has(key) || occupied.has(a.exclusiveGroup)) continue
      if (a.conflict) add('unknown', '附件重复引用或合同信息冲突', '核实合同主体、金额及日期', a)
      else add(...qualify(a, p), a)
    }
    if (before === rows.length) add('gap', '没有其他可引用的独立合同', '核对是否还有符合条件的项目')
  })
  return rows
}

// Reallocate from the run's own candidates after manual edits, never from current project assets.
export function allocate(scores, rows) {
  const used = new Set(),
    remaining = new Map()
  const result = rows.map((r) => ({ ...r, maxGain: null }))
  for (const kind of ['ready', 'missing'])
    for (const r of result) {
      if (r.kind !== kind) continue
      const key = JSON.stringify([r.scoreId, r.groupId])
      const left = remaining.get(r.scoreId) ?? difference(scores[r.index])
      if (left === null) continue
      r.maxGain = used.has(key) ? 0 : Math.min(left, r.points)
      used.add(key)
      remaining.set(r.scoreId, round(left - r.maxGain))
    }
  return result
}

export function opportunitySnapshot(scores, inputs = {}) {
  const rows = allocate(scores, candidates(scores, inputs))
  return { opportunities: JSON.parse(JSON.stringify(rows)), opportunityTasks: [] }
}

export function adopt(run, id) {
  const phase = run.phase3
  const r = phase?.opportunities?.find((o) => o.id === id)
  if (!r || phase.opportunitiesStale || r.maxGain === 0 || difference(run.scores[r.index]) === 0)
    return
  const tasks = (phase.opportunityTasks ??= [])
  if (tasks.some((t) => t.id === id)) return
  tasks.push({
    id,
    scoreId: r.scoreId,
    action: r.action,
    contractId: r.contractId,
    status: '待整改',
    at: Date.now(),
  })
}

export function summary(rows, kind) {
  const values = rows.filter((r) => r.kind === kind && Number.isFinite(r.maxGain))
  return values.length ? round(values.reduce((sum, r) => sum + r.maxGain, 0)) : null
}
