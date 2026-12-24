import { actual } from './metrics.js'
const round = (n) => +n.toFixed(6)
export function scoreSummary(run) {
  const scores = run.scores || []
  if (scores.length) {
    const rated = scores.filter((s) => actual(s) != null)
    const pending = scores.length - rated.length
    return {
      label: pending ? '已核定得分小计' : '模拟得分',
      reference: false,
      count: rated.length,
      pending,
      value: rated.length ? round(rated.reduce((v, s) => v + actual(s), 0)) : null,
      max: rated.length ? round(rated.reduce((v, s) => v + s.max, 0)) : null,
      note: pending
        ? '只汇总已核定项及其对应满分，待核定项不按零分计算。'
        : '按识别到的评分项汇总，人工核定分优先。模拟结果仅供参考。',
      rows: scores.map((s) => [
        s.name,
        actual(s) ?? '待核定',
        s.max ?? '未知',
        s.value,
        s.manual,
        s.manualReason,
        s.range,
        s.reason,
        s.advice,
        (s.sources || [s.source])
          .filter(Boolean)
          .map((r) => [r.file, r.loc, r.text].join(' '))
          .join('；'),
        (s.evidence || []).map((r) => [r.file, r.loc, r.text].join(' ')).join('；'),
      ]),
    }
  }
  const rows = (run.items || [])
    .filter((i) => i.status !== '不适用' && i.review !== '标记误报')
    .map((i) => [
      i.title || i.rule?.name,
      i.status,
      i.status === '符合要求' ? 1 : i.status === '不符合要求' ? 0 : '待核定',
      i.reason,
      i.advice,
    ])
  const count = rows.filter((r) => Number.isFinite(r[2])).length
  const passed = rows.filter((r) => r[2] === 1).length
  return {
    label: '质检参考分',
    reference: true,
    count,
    pending: rows.length - count,
    value: count ? +((100 * passed) / count).toFixed(2) : null,
    max: 100,
    rows,
    note: count
      ? '本版没有可用的评分表。符合 ' +
        passed +
        ' 项 ÷ 已判定 ' +
        count +
        ' 项 × 100，按检查项等权计算。待核定项不计入，不能代替评标得分。'
      : '暂无可计分的检查项。请在第 2 步补录评分标准，再重新质检。',
  }
}
export function scoreSheets(run, name, version) {
  const s = scoreSummary(run)
  return [
    {
      name: '得分汇总',
      rows: [
        ['项目', '版本', '得分类型', '得分', '对应满分', '已计入', '待核定', '计算说明'],
        [name, version, s.label, s.value ?? '待核定', s.max, s.count, s.pending, s.note],
      ],
    },
    {
      name: '得分明细',
      rows: [
        s.reference
          ? ['检查项', '检查结果', '计分（每项1分）', '原因', '建议']
          : [
              '评分项',
              '有效得分',
              '满分',
              '自动估分',
              '人工核定',
              '调整依据',
              '估分区间',
              '原因',
              '建议',
              '评分依据',
              '投标证据',
            ],
        ...s.rows,
      ],
    },
  ]
}
