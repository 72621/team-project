import { coverageStats, reviewRows } from './review.js'
import { actual, total, pending, focusRows, rate } from './metrics.js'
export function tables(project, run) {
  const t = []
  const s = (name, rows) => t.push({ name, rows })
  const esc = (v) => (v === null || v === undefined ? '' : String(v))
  const line = (r) =>
    `${esc(r.file)}|${esc(r.loc)}|${r.page ? '第' + r.page + '页' : r.chapter || ''}|${esc(r.text ?? '')}`
  const base = [
    ['项目名称', esc(project.name), '行业', esc(project.industry)],
    [
      '本地项目 ID',
      esc(project.id),
      '更新',
      esc(new Date(project.updated).toLocaleString('zh-CN')),
    ],
    [
      '说明',
      project.demo ? '演示项目' : '正式项目',
      '质检版本',
      esc(new Date(run.date).toLocaleString('zh-CN')),
    ],
    ['检查引擎', run.engine, '评分接入', run.scoring ? '是' : '否'],
    ['耗时(秒)', esc(run.duration), '文件数', esc(run.files.length)],
  ]
  if (run.ai) base.push(['AI 核验模式', run.ai.mode, '本次模型 Token', run.ai.stats?.tokens ?? '—'])
  s('基本信息', [['字段', '值', '字段', '值'], ...base])

  const fc = run.files.map((f) => [f.name, f.kind, f.count, esc((f.warnings || []).join('；'))])
  const snapshot = run.phase3?.coverage
  if (snapshot) {
    for (const file of snapshot.files)
      for (const g of file.groups)
        fc.push([
          file.name,
          '解析单元 · ' + g.kind,
          g.done + '/' + (g.total ?? '未知'),
          '完成 / 总数',
        ])
    fc.push([
      '招标原文分类',
      '完成 / 总数',
      snapshot.original.done + '/' + snapshot.original.total,
      '待分类 ' + snapshot.original.pending + ' 段',
    ])
  }
  if (run.coverage?.length) {
    const stats = coverageStats(run.coverage)
    fc.push([
      '已解析条件核验覆盖率',
      stats.percent,
      stats.done + '/' + stats.total,
      '排除 ' + stats.excluded + ' 条，未解析页面不计入分母',
    ])
    fc.push(['招标位置', '原文条件', '规则 / 状态', '投标证据或排除原因'])
    for (const x of run.coverage)
      fc.push([
        x.row.file + ' · ' + x.row.loc,
        x.part,
        x.names.join('、') + ' / ' + x.status,
        x.reason || x.evidence.join('；'),
      ])
  }
  s('文件覆盖', [['文件', '类别', '行数', '警告'], ...fc])

  const items = run.items || []
  const catCount = {},
    states = {}
  for (const item of items.filter(pending)) states[item.status] = (states[item.status] || 0) + 1
  items.forEach((i) => {
    catCount[i.category] = (catCount[i.category] || 0) + 1
  })
  s('结果概览', [
    ['类别', '数量'],
    ...Object.entries(catCount).map(([k, v]) => [k, v]),
    ['合计', items.length],
    ['待处理构成（按检查结果）', '数量'],
    ...Object.entries(states),
  ])

  s('重点审查', [
    ['规则', '状态', '标准', '证据'],
    ...focusRows(run).map((g) => [
      g.rule.name,
      g.status,
      g.rule.standard,
      g.items
        .flatMap((i) => i.evidence)
        .map(line)
        .join('；'),
    ]),
  ])
  const qual = items.filter((i) => i.category === '废标项' || i.rule.category === '资格')
  s('资格及废标', [
    ['标题', '类别', '级别', '状态', '原因', '依据', '证据'],
    ...qual.map((i) => [
      i.title,
      i.category,
      i.level,
      i.status,
      esc(i.reason),
      esc(i.rule?.reference ?? ''),
      (i.evidence || []).map(line).join('；'),
    ]),
  ])

  const six = ['废标项', '负偏离', '评分点可见性', '最高分档', '跨册一致性', '文字质量']
  s('六大类别详情', [
    ['类别', '标题', '级别', '状态', '原因', '建议', '影响', '要求', '处理', '备注', '证据'],
    ...six.flatMap((c) =>
      items
        .filter((i) => i.category === c)
        .map((i) => [
          c,
          i.title,
          i.level,
          i.status,
          esc(i.reason),
          esc(i.advice),
          esc(i.impact),
          i.rule.standard,
          i.review,
          i.comment,
          (i.evidence || []).map(line).join('；'),
        ])
    ),
  ])

  const dateItems = items.filter((i) =>
    /日期|时间|有效期/.test(i.title + i.reason + (i.rule?.standard ?? ''))
  )
  s('日期专项', [
    ['标题', '要求', '状态', '原因', '证据'],
    ...dateItems.map((i) => [
      i.title,
      esc(i.rule?.standard ?? ''),
      i.status,
      esc(i.reason),
      (i.evidence || []).map(line).join('；'),
    ]),
  ])

  const cert = items.filter((i) =>
    /人员|证书|证明|资质/.test(i.title + i.reason + (i.rule?.category ?? ''))
  )
  s('人员证书核验', [
    ['标题', '级别', '状态', '原因', '建议', '证据'],
    ...cert.map((i) => [
      i.title,
      i.level,
      i.status,
      esc(i.reason),
      esc(i.advice),
      (i.evidence || []).map(line).join('；'),
    ]),
  ])

  const equip = items.filter((i) =>
    /设备|参数|技术/.test(i.title + i.reason + (i.rule?.standard ?? ''))
  )
  s('设备参数对照', [
    ['标题', '标准要求', '状态', '原因', '证据'],
    ...equip.map((i) => [
      i.title,
      esc(i.rule?.standard ?? ''),
      i.status,
      esc(i.reason),
      (i.evidence || []).map(line).join('；'),
    ]),
  ])

  const scores = run.scores || []
  s('模拟评标', [
    [
      '评分项',
      '原始标准',
      '满分',
      '自动',
      '区间',
      '人工',
      '调整依据',
      '有效分',
      '可提升',
      '原因',
      '建议',
      '证明',
    ],
    ...scores.map((x) => [
      x.name,
      (x.sources || [x.source]).map(line).join('；'),
      x.max,
      x.value,
      x.range,
      x.manual,
      x.manualReason,
      actual(x),
      actual(x) == null ? '暂无法计算' : x.max - actual(x),
      x.reason,
      x.advice,
      x.evidence.map(line).join('；'),
    ]),
    ['合计', '', '', '', '', '', '', total(scores)],
  ])
  const versions = project.audit2.runs
  const version = versions.findIndex((r) => r === run || r.date === run.date)
  const revisions = reviewRows(versions[version - 1], run)
  s('整改任务', [
    ['状态', '问题', '建议', '备注'],
    ...revisions.map((c) => [
      c.status,
      c.source.text,
      '条款复核',
      c.conditions.map((x) => (x.before || x.after).part + ' · ' + x.state).join('；'),
    ]),
    ...(run.phase3?.opportunityTasks || []).map((r) => [
      r.status,
      '提分材料',
      r.action,
      r.contractId,
    ]),
    ...items.filter(pending).map((i) => [i.review || i.status, i.title, i.advice, i.comment]),
    ...Object.entries({
      fixed: '已整改',
      remain: '未整改',
      added: '新增',
      unknown: '无法确认',
    }).flatMap(([k, label]) => run.diff[k].map((x) => [label, x])),
  ])
  s('待核与未执行', [
    ['标题', '状态', '原因', '建议', '证据'],
    ...items
      .filter((i) => ['证据不足', '待人工确认', '检查失败'].includes(i.status))
      .map((i) => [i.title, i.status, i.reason, i.advice, i.evidence.map(line).join('；')]),
    ...run.rules
      .filter((r) => !items.some((i) => i.rule.id === r.id))
      .map((r) => [r.name, r.enabled ? '无逐项结果' : '已停用', r.standard]),
  ])
  s('历史版本', [
    ['时间', '结果数', '秒', '得分', '整改率'],
    ...project.audit2.runs
      .filter((v) => v.date <= run.date)
      .map((v) => [
        new Date(v.date).toLocaleString(),
        v.items.length,
        v.duration,
        total(v.scores),
        rate(v.diff),
      ]),
  ])
  return t.map((sheet) => ({ ...sheet, rows: sheet.rows.map((row) => row.map((v) => v ?? '—')) }))
}
