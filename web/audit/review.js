import { conditionText } from './parse.js'

// Keep the denominator independent of active filters and the number of rules
// matching one clause. A definite failure also counts as a completed check.
export function coverageStats(entries = [], before = false) {
  const excluded = entries.filter((e) => e.status === '人工排除').length
  const total = entries.length - excluded
  const done = entries.filter((e) =>
    before
      ? e.status === '已配置'
      : ['符合要求', '不符合要求'].includes(e.status) && e.complete !== false
  ).length
  return {
    excluded,
    total,
    done,
    open: total - done,
    percent: total ? Math.round((1000 * done) / total) / 10 + '%' : '—',
  }
}

function conditionKey(entry) {
  return JSON.stringify([conditionText(entry.row.chapter || ''), conditionText(entry.part)])
}
function group(entries) {
  const map = new Map()
  for (const entry of entries) {
    const key = conditionKey(entry)
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(entry)
  }
  return map
}
export function reviewRows(previous, current) {
  if (!previous?.coverage || !current?.coverage) return []
  const old = group(previous.coverage),
    now = group(current.coverage)
  const groups = new Map()
  for (const [key, rows] of old) {
    const before = rows[0]
    const source = JSON.stringify([before.row.file, before.row.loc, before.row.text])
    const after = now.get(key) || []
    const stable =
      rows.length === 1 && after.length === 1 && before.basis && before.basis === after[0].basis
    const state =
      before.status === '人工排除'
        ? '人工排除'
        : !stable || after[0].complete === false
          ? '无法确认'
          : after[0].status === '符合要求'
            ? before.status === '符合要求'
              ? '保持符合'
              : '已整改'
            : after[0].status === '不符合要求'
              ? '仍存在'
              : '无法确认'
    if (!groups.has(source)) groups.set(source, { source: before.row, conditions: [] })
    groups
      .get(source)
      .conditions.push({ before, after: after.length === 1 ? after[0] : null, state })
  }
  const result = []
  for (const parent of groups.values()) {
    const pending = parent.conditions.filter(
      (c) => !['符合要求', '人工排除'].includes(c.before.status)
    )
    const newlyFailed = parent.conditions.some(
      (c) => c.before.status === '符合要求' && c.after?.status === '不符合要求'
    )
    if (!pending.length && !newlyFailed) continue
    const fixed = pending.filter((c) => c.state === '已整改').length
    const unresolved = parent.conditions.some(
      (c) => c.before.status !== '人工排除' && c.state === '无法确认'
    )
    const status = newlyFailed
      ? '新增风险'
      : fixed === pending.length && !unresolved
        ? '已整改'
        : fixed
          ? '部分整改'
          : unresolved
            ? '无法确认'
            : '仍存在'
    result.push({ ...parent, fixed, total: pending.length, status })
  }
  for (const [key, rows] of now) {
    if (old.has(key)) continue
    for (const after of rows)
      if (after.status === '不符合要求')
        result.push({
          source: after.row,
          status: '新增风险',
          fixed: 0,
          total: 0,
          conditions: [{ before: null, after, state: '新增风险' }],
        })
  }
  return result
}
