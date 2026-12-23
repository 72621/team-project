import sample from './samples.json' with { type: 'json' }
import { bandwidthUnits, normalizeRates, boundBefore, compareBound } from './audit/measurement.js'
const uuid = () => crypto.randomUUID()
const patterns = sample.topics.map(([key, re]) => [key, new RegExp(re, 'i')])
const tag = (s) => patterns.find((x) => x[1].test(s))?.[0] || ''
const units = { ...sample.units, ...bandwidthUnits }
const quantity = new RegExp(
  '(\\d+(?:\\.\\d+)?)\\s*(' +
    Object.keys(units)
      .sort((a, b) => b.length - a.length)
      .join('|') +
    ')',
  'ig'
)
function values(s) {
  return Array.from(normalizeRates(s.normalize('NFKC')).matchAll(quantity), (m) => {
    const [dim, k] = units[m[2].toLowerCase()]
    const op = boundBefore(m.input.slice(Math.max(0, m.index - 16), m.index))
    return { dim, num: +m[1] * k, text: m[0], op }
  })
}
function compare(r, d) {
  for (const a of values(r.text))
    for (const b of values(d.text)) {
      if (a.dim !== b.dim) continue
      const upper =
        !/不少于|不低于|不得低于|至少|≥|下限/.test(r.text) &&
        (/故障响应|交付工期|到场时间/.test(r.tag) ||
          /不得超过|不超过|不高于|最多|至多|以内|≤|上限/.test(r.text))
      const verdict = compareBound(b.op, b.num, upper ? null : a.num, upper ? a.num : null)
      return { a, b, bad: verdict === '负偏离', uncertain: verdict === null }
    }
}
function parse(raw, bid = false) {
  const rows = []
  let volume = bid ? '技术册' : '招标文件'
  raw.split(/\r?\n/).forEach((line, i) => {
    line = line.trim()
    if (/^【.{1,100}】$/.test(line)) {
      volume = line.slice(1, -1)
      return
    }
    if (/^(目录|第.{1,5}章.{0,25}|第\s*\d+\s*页|招标文件|投标文件)$/.test(line)) return
    for (let part of line.split(/[；;]|(?<=。)(?=[★◆\d])/)) {
      const text = part
        .trim()
        .replace(
          /^(?:第[一二三四五六七八九十\d]+条|[（(]?\d+(?:\.\d+)*[.、）)\s]+|[一二三四五六七八九十]+、)\s*/,
          ''
        )
      if (text.length < 3) continue
      if (text.length > 1800) throw Error('单条超过 1800 字，请按条款分行。')
      const t = tag(text),
        title =
          t ||
          text
            .replace(/^[★* ]+/, '')
            .split(/[：:，。]/)[0]
            .slice(0, 16) ||
          '其他条款'
      const kind = /★|废标|投标无效|否决投标|无效投标|实质性|一票否决/.test(text)
        ? '实质条款'
        : /满分|最高档|得分|评分|加分|\d+分(?!钟)/.test(text)
          ? '评分项'
          : '一般条款'
      rows.push({ text, title, kind, tag: t, line: i + 1, loc: volume + ' · 行 ' + (i + 1) })
    }
  })
  if (!rows.length || rows.length > (bid ? 1500 : 500))
    throw Error('请核对分段，单次支持 1 至 500 条要求、1 至 1500 条应答。')
  return rows
}
function materials(p, kb) {
  let rows = []
  for (const x of kb) {
    if (x.demo && !p.demo) continue
    x.text.split(/\r?\n/).forEach((s, i) => {
      if (/^【.+】$/.test(s)) return
      for (const part of s.match(/.{1,350}/gu) || [])
        if (part.trim().length >= 3)
          rows.push({
            source: x.title + (x.text.includes('\n') ? ' · 行 ' + (i + 1) : ''),
            text: part,
            tag: tag(part) || tag(x.title),
          })
    })
  }
  if (rows.length > 2500) throw Error('知识片段超过 2500 个，请精简资料。')
  return rows
}
function grams(s) {
  const str = s.replace(/[^一-鿿A-Za-z]/g, '')
  const pairs = new Set()
  for (let i = 1; i < str.length; i++) pairs.add(str.slice(i - 1, i + 1))
  return pairs
}
function matchAll(req, docs) {
  const sets = docs.map((d) => grams(d.text.slice(0, 350)))
  return req.map((r) => {
    const a = grams(r.text.slice(0, 350)),
      hits = []
    docs.forEach((d, j) => {
      const same = r.tag && r.tag === d.tag
      if (!same && r.tag && d.tag) return
      let overlap = 0,
        score = 0
      for (const g of a) if (sets[j].has(g)) overlap++
      const frac = overlap / Math.max(1, Math.min(a.size, sets[j].size))
      if (r.vector && d.vector)
        for (let i = 0; i < d.vector.length; i++) score += d.vector[i] * r.vector[i]
      if (same || frac >= 0.28 || (score > 0.71 && frac > 0.04) || score > 0.86)
        hits.push({ d, rank: (same ? 0.55 : 0) + frac * 0.45 + score })
    })
    return hits.sort((x, y) => y.rank - x.rank).map((h) => h.d)
  })
}
function audit(p) {
  const start = performance.now(),
    req = parse(p.tender),
    docs = parse(p.bid, true),
    matches = matchAll(req, docs),
    issues = [],
    mapping = []
  function flag(r, d, category, level, why, fix, extra = '') {
    const key = [r.line, r.title, category, r.text.slice(0, 32)].join('/')
    issues.push({ key, category, level, why, fix, extra, req: r, doc: d, title: r.title })
  }
  req.forEach((r, i) => {
    const ds = matches[i],
      d = ds[0],
      fatal = r.kind === '实质条款',
      score = r.kind === '评分项'
    mapping.push({ req: r, doc: d })
    if (!d)
      return flag(
        r,
        null,
        fatal ? '废标风险' : score ? '评分点可见性' : '负偏离',
        fatal ? '高' : '中',
        '未定位到对应应答',
        '核实是否漏答，补充独立小节及证明材料。'
      )
    let comp = ds.map((x) => ({ x, c: compare(r, x) })).filter((y) => y.c)
    const fail = comp.find((y) => y.c.bad)
    const uncertain = comp.find((y) => y.c.uncertain)
    if (fail)
      flag(
        r,
        fail.x,
        fatal ? '废标风险' : score ? '最高分档' : '负偏离',
        score ? '中' : '高',
        '要求 ' +
          fail.c.a.text +
          '，应答 ' +
          (fail.c.b.op === '=' ? '' : fail.c.b.op) +
          fail.c.b.text,
        score
          ? '对照最高档门槛，按实际具备的条件申报并附证明。'
          : '请核实履约能力，确认可满足后修订承诺，否则按偏离处理。'
      )
    else if (
      uncertain ||
      (values(r.text).length && !comp.length) ||
      /不满足|无法提供|不支持|不响应|不承诺|待确认|待核定|待补充对应|待商务/.test(d.text)
    )
      flag(
        r,
        uncertain?.x || d,
        fatal ? '废标风险' : score ? '评分点可见性' : '负偏离',
        fatal ? '高' : '中',
        '应答待确认或缺少可比指标',
        '核对单位和原文，补充可验证的参数或依据。'
      )
    const base = comp[0],
      conflict = comp.find((y) => y.c.b.dim === base.c.b.dim && y.c.b.num !== base.c.b.num)
    if (conflict)
      flag(
        r,
        conflict.x,
        '跨册一致性',
        '高',
        base.c.b.text + ' 与 ' + conflict.c.b.text + ' 口径冲突',
        '核定统一口径，同步修改各处应答。',
        base.x.loc + '　' + base.x.text
      )
  })
  for (const d of docs) {
    const word = d.text.match(
      /待补充|待填写|待完善|待定|XXX+|此处填写|_{3,}|[，。！？]{2,}|的的|进行进行|[【\[]占位/i
    )
    if (word)
      flag(
        req.find((r) => d.tag && r.tag === d.tag) || {
          title: d.title,
          line: 0,
          text: '文字与版式检查',
          loc: '全文',
        },
        d,
        '文字质量',
        '低',
        '发现“' + word[0] + '”',
        '补齐占位内容，检查错字和标点。'
      )
  }
  issues.sort((a, b) => '高中低'.indexOf(a.level) - '高中低'.indexOf(b.level))
  const seen = {}
  for (const x of issues) {
    seen[x.key] = (seen[x.key] || 0) + 1
    x.key += '/' + seen[x.key]
  }
  return {
    issues,
    mapping,
    covered: mapping.filter((x) => x.doc).length,
    total: req.length,
    bid: p.bid,
    tender: p.tender,
    date: Date.now(),
    duration: Math.max(0.001, +((performance.now() - start) / 1000).toFixed(3)),
  }
}
async function draft(p, kb, ai, approved) {
  const rows = approved ? approved.map((r) => ({ ...r, tag: tag(r.text) })) : parse(p.tender),
    docs = materials(p, kb)
  if (ai && docs.length) {
    try {
      if (rows.length + docs.length > 250) throw Error()
      const { embeddings } = await import('./semantic.js')
      await embeddings([...rows, ...docs])
    } catch {
      throw Error('语义模型未能载入，或总片段超过 250 条。取消勾选“语义增强”即可快速起草。')
    }
  }
  const matches = matchAll(rows, docs)
  rows.forEach((r, i) => {
    delete r.vector
    const d = matches[i][0]
    r.source = d?.source || ''
    r.evidence = d?.text || ''
    r.answer = r.evidence || '待补充对应材料并核验。'
    const comparison = d && compare(r, d)
    if (comparison?.bad || comparison?.uncertain)
      r.answer = '待确认履约差距。现有资料记载：' + r.answer
    if (r.tag === '报价明细')
      r.answer = '报价明细待商务核定。请列明产品规格、数量、单价、税率及服务期。'
  })
  const titles = [...new Set(rows.map((r) => r.title))].slice(0, 6).join('、')
  const intro = [
    '本项目重点核对' + titles + '。实施前逐项确认现场条件、责任分工和验收标准。',
    rows.some((r) => /带宽|无线/.test(r.tag))
      ? '对照接入清单核实线路、端口和覆盖范围，在试点区验证切换与回退，再按区域实施割接并留存测试记录。'
      : '依据需求清单安排分阶段实施和联调，逐项记录验证结果。',
    rows.some((r) => r.tag === '故障响应')
      ? '交付后由服务台登记工单，记录受理、响应和恢复时间，安排客户回访。'
      : '验收时提交交付清单、测试记录和待确认事项。',
  ].join('')
  return { rows, intro, method: ai && docs.length ? 'BGE 语义检索 + 模板' : '条款检索 + 模板' }
}
function example(
  name = '云川市智慧校园网络升级项目',
  industry = '教育',
  tender = sample.campus,
  bid = sample.flawed,
  index = 0
) {
  const updated = Date.now() - index * 49000000
  const p = {
    id: uuid(),
    name,
    industry,
    tender,
    bid,
    updated,
    demo: true,
    versions: [],
    context: '',
  }
  if (bid) p.versions.push({ ...audit(p), duration: 0, date: updated })
  return p
}
async function initial() {
  const kb = sample.kb.map(([title, category, _, text]) => ({
    title,
    category,
    text,
    id: uuid(),
    demo: true,
  }))
  const projects = [example(), ...sample.other.map((a, i) => example(...a, i + 1))]
  projects[1].draft = await draft(projects[1], kb, false)
  return { kb, projects, rev: 0 }
}
const key = 'bzt:share:v1'

export async function api(path, body) {
  if (path === 'state') {
    const { state } = await import('./audit/store.js')
    return state(body, key, initial)
  }
  if (path === 'example') return example()
  if (path === 'audit') return audit(body)
  if (path === 'draft') return draft(body.project, body.kb, body.ai, body.approved)
  if (path === 'reference')
    return matchAll([body.requirement], materials(body, body.kb))[0].slice(0, 3)
  const files = await import('./files.js')
  if (path === 'import') return files.read(body.get('file'))
  return files.word(body, path.split('/')[1])
}
