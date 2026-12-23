import { coverageStats } from '../review.js'

export const unitNames = {
  page: '页',
  paragraph: '段落',
  tableRow: '表格行',
  sheetRow: '工作表行',
  image: '图片',
  line: '文本行',
}
export const sourceKey = (r) =>
  JSON.stringify(r.rowId ? [r.docId, r.revision, r.rowId] : [r.file, r.loc, r.text])

function fileStats(d) {
  const groups = new Map(),
    gaps = []
  const rows = new Map(d.rows.map((r) => [r.rowId, r]))
  for (const u of d.units || []) {
    if (!groups.has(u.kind))
      groups.set(u.kind, {
        kind: u.kind,
        total: 0,
        done: 0,
        partial: 0,
        failed: 0,
        pending: 0,
        blank: 0,
        excluded: 0,
      })
    const g = groups.get(u.kind)
    if (u.unknownTotal) g.total = null
    else if (g.total !== null) g.total++
    if (u.status === 'ok') g.done++
    else {
      if (!u.unknownTotal) g[u.status]++
      const candidates = u.rowIds.map((id) => rows.get(id)).filter(Boolean)
      const row =
        candidates.find(
          (r) =>
            r.scan &&
            (r.confidence < 0.75 || /(?:有效期至|截止日期|到期日)[：:\s]*\d{0,3}$/.test(r.text))
        ) || candidates[0]
      const page = u.page ?? row?.page ?? null
      gaps.push({
        id: u.id,
        status: u.status,
        reason: u.reason || '未取得正文',
        row: row || {
          docId: d.id,
          revision: d.revision,
          file: d.name,
          kind: d.kind,
          page,
          chapter: '',
          loc: u.loc || (page ? '第 ' + page + ' 页' : u.id),
          text: '',
          unitId: u.id,
        },
      })
    }
  }
  return {
    id: d.id,
    name: d.name,
    revision: d.revision,
    parser: d.parser || '未采集',
    groups: [...groups.values()],
    gaps,
    warnings: d.warnings || [],
  }
}

function classify(e) {
  if (e.status === '人工排除' && e.reason?.trim()) return '人工排除'
  if (e.scoring) return '评分条件'
  if (e.required) return '强制要求'
  if (e.ruleIds?.length) return '一般要求'
  if (/^(目录|目次|第\s*\d+\s*页)|[.·…]{3,}\s*\d+$/.test(e.part)) return '目录页眉'
  if (/^(说明|备注|注)[:：]/.test(e.part) && !/(须|应|不得|必须|至少)/.test(e.part)) return '说明'
  return '待分类'
}
export function originalStats(docs, entries) {
  const blocks = new Map()
  function add(row, label) {
    const key = sourceKey(row)
    if (!blocks.has(key)) blocks.set(key, { row, labels: new Set() })
    blocks.get(key).labels.add(label)
  }
  for (const d of docs.filter((d) => d.kind === '招标文件')) {
    for (const r of d.ignoredRows || []) add(r, '目录页眉')
    for (const r of d.rows) add(r, null)
  }
  for (const e of entries) for (const r of e.row.originals || [e.row]) add(r, classify(e))
  const list = Array.from(blocks.values(), ({ row, labels }) => {
    labels.delete(null)
    if (!labels.size)
      labels.add(
        /^(第\s*\d+\s*页|page\s*\d+|[.·…—_=-]{4,})/i.test(row.text) ? '目录页眉' : '待分类'
      )
    return { row, labels: [...labels] }
  })
  const pending = list.filter((b) => b.labels.includes('待分类')).length
  return { total: list.length, done: list.length - pending, pending, excluded: 0, blocks: list }
}

export function conditionStats(entries, before = false) {
  const safe = entries.map((e) =>
    e.status === '人工排除' && !e.reason?.trim() ? { ...e, status: '未识别' } : e
  )
  const result = coverageStats(safe, before)
  return { ...result, pending: result.open }
}
export function coverageSnapshot(docs, entries, config = {}, before = false) {
  const result = {
    files: docs.map(fileStats),
    original: originalStats(docs, entries),
    conditions: conditionStats(entries, before),
    history: config.dispositionHistory || [],
  }
  if (config.mode === '专项') {
    result.special = {
      category: config.category,
      ...conditionStats(
        entries.filter((e) => e.inScope),
        before
      ),
    }
  }
  return JSON.parse(JSON.stringify(result))
}
export function disposition(config, key, decision) {
  const map = (config.dispositions ??= {})
  const previous = map[key]
  const reason = decision?.reason?.trim()
  if (decision && !decision.ruleId && !reason) throw Error('请填写排除原因')
  if (!decision && !previous) return
  if (decision) map[key] = decision.ruleId ? { ruleId: decision.ruleId } : { reason }
  else delete map[key]
  const log = (config.dispositionHistory ??= [])
  log.push({
    key,
    at: Date.now(),
    action: decision ? (reason ? '排除' : '补录') : '恢复',
    reason: reason || previous?.reason || '',
    ruleId: decision?.ruleId,
  })
}
