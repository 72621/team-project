import { projectRules } from '../coverage.js'
import { init, split } from '../run.js'

const tender = '招标文件'
const name = '云海市智慧校园项目'
const company = '云海星汐合成科技社'
const type = '智慧校园'
const performance =
  '企业业绩：每个合格项目得2分，封顶10分。限投标人本企业智慧校园合同，金额不低于100万元，验收日期2024-01-01至2026-06-30，须附合同及验收证明。'

// PDF drawing coordinates are shared with tools/demo29/generate.py (600 x 800 pt).
function document(id, file, kind, revision, pages, scan = 0) {
  const pdf = file.endsWith('.pdf')
  const sheet = file.endsWith('.xlsx')
  const chapter = file.split('.')[0]
  const rows = [],
    units = [],
    warnings = []
  pages.forEach((lines, p) => {
    const page = pdf ? p + 1 : null
    const unit = (key, kind, status = 'ok') => ({
      id: id + '/' + key,
      docId: id,
      revision,
      kind,
      status,
      rowIds: [],
    })
    const u = unit(p + 1, 'page')
    if (pdf) units.push(u)
    if (!lines.length) {
      u.status = 'blank'
      u.reason = '合成空白扫描页，已核对无正文'
    }
    lines.forEach((text, i) => {
      const rowId = [id, p + 1, i + 1].join('/')
      const loc = pdf
        ? '第' + page + '页 第' + (i + 1) + '行'
        : sheet
          ? '明细!A' + (i + 2)
          : '段落 ' + (i + 1)
      const row = {
        docId: id,
        revision,
        rowId,
        page,
        chapter,
        loc,
        text,
        file,
        kind,
        start: 0,
        end: text.length,
      }
      if (pdf) {
        row.boxes = [
          { x: 48 / 600, y: (110 + i * 38) / 800, w: (text.length * 12) / 600, h: 18 / 800 },
        ]
        row.method = scan === page ? '合成扫描转录' : '合成文本'
      }
      rows.push(row)
      const owner = pdf ? u : unit(i + 1, sheet ? 'sheetRow' : 'paragraph')
      if (!pdf) units.push(owner)
      owner.rowIds.push(rowId)
    })
  })
  return { id, name: file, kind, revision, rows, units, warnings, scan }
}

export function minimalDemo() {
  return [
    document('notice', '招标文件.pdf', tender, 'T1', [
      ['投标截止时间：2026年6月30日', '资格要求：体系认证证书须在投标截止日有效，否则否决投标。'],
      ['故障响应时间不超过30分钟，故障恢复时间不超过4小时。', '工期须跨册一致。'],
    ]),
    document('params', '技术参数.xlsx', tender, 'T1', [
      ['主链路带宽至少1000Mbps，备用链路带宽至少500Mbps。'],
    ]),
    document('rubric', '评标办法.docx', tender, 'T1', [[performance]]),
    document('tech', '技术册.pdf', '技术文件', 'V1', [
      [
        '故障响应时间60分钟，故障恢复时间8小时。',
        '备用链路带宽200Mbps，主链路带宽800Mbps。',
        '工期45天',
      ],
      [],
    ]),
    document('biz', '商务册.docx', '商务文件', 'V1', [
      [
        '工期30天',
        '企业业绩3个，附合同及验收证明。',
        ...[1, 2, 3].flatMap((i) => [
          'YH-00' + i + ' 合同 ' + company + ' 智慧校园 120万元',
          'YH-00' + i + ' 验收证明 2025-0' + i + '-10',
        ]),
      ],
    ]),
    document('cert', '资格册.pdf', '资格文件', 'V1', [['体系认证证书有效期至2025年12月31日']], 1),
  ]
}

export function demoProject(docs = minimalDemo()) {
  const { tender, bid } = split(docs)
  const p = {
    id: crypto.randomUUID(),
    name,
    industry: '教育',
    demo: true,
    versions: [],
    context: '',
    tender: tender.map((r) => r.text).join('\n'),
    bid: bid.map((r) => r.text).join('\n'),
    updated: Date.now(),
  }
  p.audit2 = { ...init({}), docs, rules: projectRules(tender, [], bid) }
  return p
}

const scoreIds = [
  'campus',
  'drill',
  'patent',
  'site',
  'backup',
  'migration',
  'duty',
  'privacy',
  'plan',
  'price',
]
export const demoSeed = 290621
export const demoDate = '2026-06-30'

export function demoBundle(version = 1) {
  if (![1, 2, 3].includes(version)) throw RangeError('仅支持 V1–V3')
  const rev = 'V' + version
  const first = version === 1,
    last = version === 3
  const count = version + 2
  const [notice, params, rubric] = minimalDemo()
  const spec = document('notice', notice.name, tender, 'T1', [
    [
      '项目名称：' + name,
      ...notice.rows.slice(0, 2).map((r) => r.text),
      '到场时间不得超过2小时，否则否决投标。',
      '日志留存至少180天，否则否决投标。',
      '设备数量至少20台，否则否决投标。',
      '可用率至少99%，否则否决投标。',
    ],
    [
      notice.rows[2].text,
      ...['工期', '质保期', '服务期限', '付款条件', '品牌', '型号', '项目编号'].map(
        (k) => k + '须跨册一致。'
      ),
    ],
  ])
  const sheet = document('params', params.name, tender, 'T1', [
    [params.rows[0].text, '时延不超过20毫秒。', '功耗不超过80W。'],
  ])
  const criteria = document('rubric', rubric.name, tender, 'T1', [
    [
      performance,
      '演练：每场得1分，封顶3分。',
      '发明专利：每项得1分，封顶2分。',
      '驻点：每个得1分，封顶2分。',
      ...['备份策略', '迁移计划', '值班制度', '隐私指引'].map(
        (k) => k + '：内容完整得2分，满分2分，评委主观评价0至2分。'
      ),
      '实施方案：评委主观评价0至8分，满分8分。',
      '报价：按其他有效报价确定基准价，满分30分。',
    ],
  ])
  criteria.rows.forEach((r, i) => {
    r.scoreId = 'yh/' + scoreIds[i]
  })
  const assets = []
  const cited = []
  for (let i = 1; i <= 5; i++) {
    const contractId = 'YH-' + (demoSeed + i)
    const amount = 100 + i * 10,
      accepted = '2025-0' + i + '-10'
    const lines = [contractId + ' 合同 ' + company + ' ' + type + ' ' + amount + '万元']
    if (i < 5 || last) lines.push(contractId + ' 验收证明 ' + accepted)
    const file = document('asset-' + i, contractId + '.pdf', '商务文件', rev, [lines])
    assets.push({
      contractId,
      company,
      type,
      amount,
      accepted,
      contract: file.rows[0],
      acceptance: file.rows[1] ?? null,
      document: file,
    })
    if (i <= count) cited.push(...lines)
  }
  const shared = ['工期30天', '质保期3年', '服务期限5年', '付款条件50%', '品牌：澄屿', '型号：CY80']
  const tech = document('tech', '技术册.pdf', '技术文件', rev, [
    [
      '服务参数表（上）',
      '故障响应时间' + (first ? 60 : 30) + '分钟，故障恢复时间' + (last ? 4 : 8) + '小时。',
      '备用链路带宽' + (last ? 500 : 200) + 'Mbps，主链路带宽' + (first ? 800 : 1000) + 'Mbps。',
      '时延' + (first ? 40 : 20) + '毫秒',
      '功耗' + (last ? 80 : 110) + 'W',
      '到场时间' + (first ? 3 : 2) + '小时',
    ],
    [
      '服务参数表（续）',
      '日志留存' + (first ? 90 : 180) + '天',
      '设备数量' + (last ? 20 : 12) + '台',
      '可用率' + (last ? 99 : 96) + '%',
      ...(last
        ? shared
        : first
          ? ['工期45天', '质保期1年', '服务期限2年', '付款条件70%', '品牌：雨湾', '型号：CY30']
          : [...shared.slice(0, 3), '付款条件70%', '品牌：雨湾', '型号：CY30']),
      '项目编号：' + (version === 2 ? 'YH-92' : 'YH-29'),
    ],
    [],
  ])
  const docs = [
    spec,
    document('amend', '澄清公告.pdf', tender, 'T1', [
      ['云海市云帆学园补充说明', '本次材料以北京时间为准，金额单位为人民币。'],
    ]),
    sheet,
    criteria,
    tech,
    document('biz', '商务册.docx', '商务文件', rev, [
      [
        '项目名称：' + name,
        '项目编号：YH-29',
        '投标人：' + company,
        ...shared,
        '企业业绩' + count + '个，详见随附材料。',
        ...cited,
        '演练' + (first ? 1 : 3) + '场',
        '发明专利' + (last ? 2 : 1) + '项',
        '驻点' + (last ? 2 : 1) + '个',
        '实施方案：按教学楼分区切换，每晚保留回退窗口。',
        ...(!first ? ['备份策略：每日异地备份', '迁移计划：周末分批切换'] : []),
        ...(last ? ['值班制度：全天轮班', '隐私指引：最小授权'] : []),
        first ? '联系人待填写' : '联系人：汐禾',
        '服务' + (first ? '保正' : '保证') + '书',
        first ? '进行进行回访' : '进行回访',
        last ? '校区清单附后' : '校区清单请删除',
        last ? '投标说明' : '投彪说明',
      ],
    ]),
    document(
      'cert',
      '资格册.pdf',
      '资格文件',
      rev,
      [['主体：' + company], ['体系认证证书有效期至' + (first ? 2025 : 2027) + '年12月31日']],
      2
    ),
    document('price', '报价.xlsx', '投标文件', rev, [['总报价280万元', '含税包干']]),
    document('person', '人员证明.pdf', '人员证明', rev, [
      ['运维工程师：汐禾', '内部培训凭据 SY-2901'],
    ]),
    document('device', '设备证明.pdf', '设备证明', rev, [
      [
        '交换机检测单 云检合成第29号',
        tech.rows.find((r) => r.text.startsWith('型号')).text,
        tech.rows.find((r) => r.text.startsWith('功耗')).text,
      ],
    ]),
  ]
  const policy = {
    scoreId: 'yh/campus',
    clause: performance,
    company,
    type,
    minAmount: 100,
    dateField: 'accepted',
    from: '2024-01-01',
    to: demoDate,
    points: 2,
    cited: assets.slice(0, count).map((a) => a.contractId),
  }
  return { version, docs, assets, policies: [policy] }
}

export function cloudProject(version = 1) {
  const { docs, ...demo29 } = demoBundle(version)
  const p = demoProject(docs)
  p.audit2.demo29 = demo29
  return p
}

// Return a fresh draft. Preserve only immutable history, never carry a running task or AI decisions.
export function nextDemo(p) {
  const a = p.audit2
  if (
    !p.demo ||
    !a?.demo29 ||
    a.task ||
    ['running', 'queued', 'paused'].includes(a.ai?.job?.state) ||
    a.runs.length <= (a.demo29.previousRuns ?? 0)
  )
    throw Error('仅支持已完成本版审查的云海示例')
  const next = cloudProject(a.demo29.version + 1)
  next.id = p.id
  next.audit2.demo29.previousRuns = a.runs.length
  next.audit2.runs = JSON.parse(JSON.stringify(a.runs))
  return next
}
