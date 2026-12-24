export function actual(s) {
  const valid = (v) => Number.isFinite(v) && v >= 0 && Number.isFinite(s.max) && v <= s.max
  return valid(s.manual) ? s.manual : valid(s.value) ? s.value : null
}
export function total(scores = []) {
  return scores.length && scores.every((s) => actual(s) != null)
    ? +scores.reduce((sum, s) => sum + actual(s), 0).toFixed(6)
    : '暂无法计算'
}
export function rate(diff = {}) {
  const fixed = diff.fixed?.length || 0,
    n = fixed + (diff.remain?.length || 0) + (diff.unknown?.length || 0)
  return n ? Math.round((100 * fixed) / n) + '%' : '—'
}
export const pending = (x) => !['符合要求', '不适用'].includes(x.status) && x.review !== '标记误报'
export function focusRows(run) {
  return run.rules
    .filter((r) => !r.applicability || r.enabled || r.manual)
    .filter((r) => r.origin === '自定义' || ['必查', '重点'].includes(r.priority))
    .map((rule) => {
      const items = run.items.filter((i) => i.rule.id === rule.id || i.ruleIds?.includes(rule.id))
      const has = (s) => items.some((i) => i.status === s)
      const status = has('不符合要求')
        ? '异常'
        : !items.length || has('检查失败') || has('不适用')
          ? '未完成'
          : has('待人工确认') || has('证据不足')
            ? '待确认'
            : items.every((i) => i.status === '符合要求')
              ? '通过'
              : '未完成'
      return { rule, items, status }
    })
}
