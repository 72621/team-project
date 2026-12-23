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
      ['工期30天', '企业业绩3个，附合同及验收证明。'],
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
