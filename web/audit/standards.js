import { sourceKey } from './phase3/coverageStats.js'
import { assess, scoreKey } from './score.js'

export function addStandard(config, row, name, max, reason) {
  if (!row || !name.trim() || !reason.trim() || !Number.isFinite(max) || max <= 0)
    throw Error('请选择原文，填写评分项、正数满分与补录依据')
  const key = sourceKey(row)
  const existing = assess(row, [])
  if (existing?.max != null) throw Error('该行已有分值，不能重复添加。请在模拟评标页复核。')
  const list = (config.extraScores ??= [])
  if (list.some((x) => x.key === key || scoreKey(x.source) === scoreKey(row)))
    throw Error('此处已补录，请先移除旧项')
  list.push({ key, name: name.trim(), max, reason: reason.trim(), source: row })
}
export function includeStandards(config, tender, scores) {
  for (const x of config.extraScores || []) {
    const row = tender.find((r) => sourceKey(r) === x.key && r.text === x.source.text)
    if (!row) continue
    const prev = scores.find((s) => s.source && scoreKey(s.source) === scoreKey(row))
    if (prev?.max != null) continue
    const item = {
      name: x.name,
      source: row,
      max: x.max,
      value: null,
      reason: '人工补录 · ' + x.reason,
      advice: '需人工对照原文核定分值',
      evidence: prev?.evidence || [],
      supplement: true,
    }
    if (prev) Object.assign(prev, item)
    else scores.push(item)
  }
}
