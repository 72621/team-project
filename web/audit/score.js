import { bandwidthUnits, normalizeRates, boundBefore, compareBound } from './measurement.js'
import { conditionText } from './parse.js'
import { personnelEvidence, personnelRole, personnelTopic } from './personnel.js'

// Scoring and audit share the same unit conversions. Never treat “分钟” as points.
export const norm = (s) =>
  normalizeRates(
    String(s ?? '')
      .normalize('NFKC')
      .replace(/\s+/g, '')
  ).toLowerCase()
// A body paragraph explaining what to do on recognition failure is not an OCR error.
const failure =
  /^(?:第\s*\d+\s*页\s*[·:：]?\s*)?(?:扫描件$|(?:正文|图片|文本|ocr|页面)?(?:无法识别|未识别|解析失败|失败|空白页|识别失败)(?:$|[ ，,。:：；;]))/i
export const readable = (r) =>
  typeof r?.text === 'string' && !!r.text.trim() && !failure.test(r.text.trim()) && !r.error
const units = {
  分钟: ['时', 60],
  小时: ['时', 3600],
  秒: ['时', 1],
  毫秒: ['时', 0.001],
  ms: ['时', 0.001],
  天: ['时', 86400],
  日: ['时', 86400],
  工作日: ['工作日', 1],
  年: ['月', 12],
  个月: ['月', 1],
  月: ['月', 1],
  gbps: ['带宽', 1000],
  mbps: ['带宽', 1],
  kbps: ['带宽', 0.001],
  'gbit/s': ['带宽', 1000],
  'mbit/s': ['带宽', 1],
  ...bandwidthUnits,
  g: ['带宽', 1000],
  m: ['带宽', 1],
  gb: ['容量', 1024],
  mb: ['容量', 1],
  tb: ['容量', 1048576],
  ghz: ['频率', 1000],
  mhz: ['频率', 1],
  kw: ['功率', 1000],
  w: ['功率', 1],
  万元: ['元', 10000],
  元: ['元', 1],
  名: ['人', 1],
  人: ['人', 1],
  项: ['项', 1],
  个: ['个', 1],
  场: ['场', 1],
  次: ['次', 1],
  台: ['台', 1],
  套: ['套', 1],
  份: ['份', 1],
  家: ['家', 1],
  条: ['条', 1],
  口: ['口', 1],
  '%': ['%', 1],
  公里: ['长度', 1000],
  米: ['长度', 1],
  毫米: ['长度', 0.001],
}
const amount = new RegExp(
  '(\\d+(?:\\.\\d+)?)(' +
    Object.keys(units)
      .sort((a, b) => b.length - a.length)
      .join('|') +
    ')(?![a-z])',
  'gi'
)
export function quantities(s) {
  return Array.from(norm(s).matchAll(amount), (m) => {
    const [dim, scale] = units[m[2]]
    const op = boundBefore(m.input.slice(Math.max(0, m.index - 12), m.index))
    return { dim, n: +m[1] * scale, label: m[0], index: m.index, scale, op }
  }).filter((v) => !(v.dim === '月' && /^(?:19|20)\d\d年/.test(v.label)))
}
export function constraint(s) {
  const text = norm(s)
  const all = quantities(text),
    a = all[0]
  if (!a) return null
  const before = text.slice(0, a.index)
  const range = before.match(/(\d+(?:\.\d+)?)[~～至到—-]$/)
  const parts = all.filter((v) => v.dim === a.dim)
  const strictLow =
    /超过$|高于$|大于$|>$/.test(before) && !/(?:不|不得|不能)(超过|高于|大于)$/.test(before)
  const strictHigh =
    /(?:小于|低于|少于|<)$/.test(before) && !/(?:不|不得|不能)(低于|少于|小于)$/.test(before)
  const high =
    /不(?:得|能)?(?:大于|超过|高于)|至多|最多|上限|≤|<=|以内|分钟内|小时内|天内|响应时间|故障响应|响应时限|故障恢复|恢复时间|恢复时限|故障修复|修复时限|修复时间|到场时间|到场时限|功耗|延迟|时延|交付期|工期/.test(
      text
    )
  const low = /不(?:得|能)?(?:小于|少于|低于)|至少|≥|>=|以上|下限/.test(text)
  const exact = /必须为|等于|固定为|恰好|必须是/.test(before)
  let min = null,
    max = null
  if (range) {
    min = +range[1] * a.scale
    max = a.n
  } else if (
    parts.length > 1 &&
    /[~至到—-]|上限|不超过|不高于|≤/.test(text.slice(a.index + a.label.length, parts[1].index + 1))
  ) {
    min = a.n
    max = parts[1].n
  } else if (exact) {
    min = max = a.n
  } else if (strictHigh || (high && !low && !strictLow)) max = a.n
  else min = a.n
  return {
    dim: a.dim,
    min,
    max,
    label: text,
    judge(v) {
      if (v.dim !== a.dim) return null
      return compareBound(v.op, v.n, min, max, strictLow, strictHigh)
    },
  }
}
const points = /(\d+(?:\.\d+)?)分(?!钟|贝|米)/g
function parseLine(source) {
  const text = norm(source.text)
  if (!/\d分(?!钟|贝|米)/.test(text)) return null
  if (/^\(?\d+(?:\.\d+)?分\)?$/.test(text)) return null
  if (/^(?:总计|合计|总分|满分为|小计)/.test(text)) return null
  const name =
    source.text
      .trim()
      .replace(/^[\d.、\s]+/, '')
      .split(
        /[：:|，,（(【\t]|(?:满分|每提供|每有|每项|每个|每具备|每增加|每获得|每名)|\d+(?:\.\d+)?\s*分/
      )[0]
      .trim() ||
    source.chapter ||
    '评分项'
  const pts = Array.from(text.matchAll(points), (m) => +m[1])
  const cap = text.match(
    /(?:满分|封顶|最高(?:可?得分?|分)?|上限|分值|共)(?:为|是|[:=])?(\d+(?:\.\d+)?)分(?!钟)/
  )
  const rate = text
    .replace(
      /每(提供|增加|有|具备|获得|满足)?一(?=个|项|场|份|人|名)/g,
      (token) => token.slice(0, -1) + '1'
    )
    .match(
      /每(?:提供|增加|有|具备|获得|满足)?(\d+)?(?:个|份|人|名|项|套|家|场|次|台|证书|案例|业绩)[^。；;，,]{0,14}?(?:加|计|得|奖励)?(\d+(?:\.\d+)?)分(?!钟)/
    )
  const tiers = Array.from(
    text.matchAll(
      /(不少于|至少|超过|达到|满|≥|不低于|不足|少于|低于|≤|至多)?(\d+)(?:个|份|人|名|项|套|家|场|次|台)(以上|及以上|以下)?[^。；;，,]{0,12}?(?:得|计|加)(\d+(?:\.\d+)?)分(?!钟)/g
    )
  )
  const max = cap ? +cap[1] : rate || /每.+?分/.test(text) ? null : Math.max(...pts)
  return { name, source, max, rate, tiers, text }
}
const topics = [
  '案例',
  '业绩',
  '项目经理',
  '人员',
  '培训',
  '证书',
  '质保',
  '售后',
  '实施方案',
  '质量保证',
  '带宽',
  '报价',
  '价格',
  '响应时间',
  '检测报告',
  '技术方案',
  '服务方案',
  '资质',
]
const round = (n) => Math.round(n * 1e8) / 1e8
export const scoreKey = (row) =>
  JSON.stringify([
    row.scoreId || '',
    conditionText(row.chapter || ''),
    row.headers || [],
    conditionText(row.text),
  ])

const missingProof = /未提供|未附|没有|无法提供|缺少|未能提供|待补|拟提供|暂缺|尚无|无合同/
// A quantity claim and a mention of a contract elsewhere are not a proof set.
// Only count distinct contract references in the same section as the claim.
function contractProof(rows, claims, count, acceptance) {
  const section = (r) => JSON.stringify([r.docId || r.file, r.chapter || ''])
  const sections = new Set(claims.map(section))
  const records = new Map()
  for (const r of rows) {
    if (!readable(r) || !sections.has(section(r))) continue
    const text = r.text.normalize('NFKC').trim()
    if (missingProof.test(text) || /劳动合同|聘用合同|合同模板|合同范本|仅供参考|样例/.test(text))
      continue
    const match =
      text.match(/^([a-z0-9][a-z0-9_/-]*\d)\s*(合同|验收证明)/i) ||
      text.match(/(?:项目)?合同编号\s*[:：]?\s*([a-z0-9][a-z0-9_/-]*\d)(?![a-z0-9_/-])/i)
    if (!match) continue
    const id = match[1].toLowerCase()
    const record = records.get(id) || {}
    if (/验收证明/.test(text)) record.acceptance = r
    else record.contract = r
    records.set(id, record)
  }
  const valid = [...records.values()].filter((x) => x.contract && (!acceptance || x.acceptance))
  if (records.size !== count || valid.length !== count) return null
  return valid.flatMap((x) => [x.contract, x.acceptance].filter(Boolean))
}

export function assess(source, bidRows) {
  const spec = parseLine(source)
  if (!spec) return null
  const { name, max, text, rate, tiers } = spec
  const keywords = topics.filter((k) => norm(name).includes(k))
  if (!keywords.length) {
    const k = topics.find((k) => text.includes(k))
    if (k) keywords.push(k)
  }
  const rows = bidRows.filter(readable)
  const staff = personnelTopic(text) && personnelEvidence(rows, personnelRole(text))
  const evidence = staff
    ? staff.evidence
    : rows.filter((r) => {
        const content = norm((r.chapter || '') + r.text)
        return content.includes(norm(name)) || keywords.some((k) => content.includes(k))
      })
  const finish = (value, reason, advice, range = '') => ({
    name,
    source,
    max,
    value,
    reason,
    advice,
    range,
    evidence,
    gap: max === null || value === null ? null : round(max - value),
  })
  const missing = (why) => finish(null, why, '补齐评分依据或请评审人员核定')
  const unverified = (why) => ({ ...missing(why), needsProof: true })
  if (/报价|价格分|基准价|评标价/.test(text))
    return missing('缺少经核实的其他报价、基准价或完整价格公式，暂无法计算')
  if (max === null) return missing('未明确单项满分，无法确定上限')
  if (!evidence.length) return missing('未定位到评分证据')
  if (staff && !staff.people.size)
    return unverified('人员姓名和本人证明未能对应，不能按标题或表格行数计分')
  const subjective =
    /主观|酌情|综合评价|评委|针对性|优良|优得|合理|可行性|[优良差](?:档|秀|\d)|[0-9][~至—-][0-9]+分/.test(
      text
    )
  if (subjective && !rate && !tiers.length) {
    const interval = text.match(/(\d+(?:\.\d+)?)[~至—-](\d+(?:\.\d+)?)分/)
    const floor = interval ? +interval[1] : 0
    return finish(
      null,
      '主观项仅列招标允许区间，未计入自动得分',
      '根据原文分档逐项人工评审',
      floor + '–' + max + ' 分'
    )
  }
  if (/每.*扣|递减|权重|折算|另加|或按/.test(text)) return missing('复合计分公式需人工复核')
  const proof = ['合同', '验收证明', '证书', '检测报告'].filter(
    (t) => text.includes(t) && /(?:须|需|应|并|须要)(?:提交|提供|附)|附上|佐证|证明材料/.test(text)
  )
  const contracts = proof.includes('合同') && /业绩|案例|项目/.test(text)
  for (const type of proof) {
    const related = evidence.filter((r) => r.text.includes(type))
    if (related.some((r) => missingProof.test(r.text)))
      return unverified('缺少要求的佐证材料：' + type)
    if (contracts && ['合同', '验收证明'].includes(type)) continue
    if (!related.length) return unverified('缺少可关联的佐证材料：' + type)
  }
  const fragments = evidence.flatMap((r) => {
    const parts = norm(r.text)
      .split(/[,。;|]/)
      .filter(Boolean)
    const relevant = parts.filter((p) => keywords.some((k) => p.includes(k)))
    return relevant.length ? relevant : parts
  })
  if (/或|同时|分别/.test(text) && rate) return missing('多个计分条件需人工核定')
  if (fragments.some((t) => /未提供|没有|无法提供|待确认|待补|拟提供|未具备/.test(t)))
    return missing('数量或证明尚未落实')
  const amounts = fragments.flatMap((t) =>
    Array.from(t.matchAll(/(\d+)(?:个|份|人|名|项|套|家|场|次|台)/g))
  )
  const counts = [...new Set(amounts.map((m) => +m[1]))]
  let value
  if (rate || tiers.length) {
    if (amounts.some((m) => boundBefore(m.input.slice(0, m.index)) !== '='))
      return missing('应答仅说明数量范围，请核对实际可计分数量')
    if (counts.length !== 1)
      return missing(counts.length ? '存在多个数量，需核对计分对象' : '缺少可核定的数量')
    const n = counts[0]
    if (rate) {
      if (rate[1] !== undefined && +rate[1] === 0) return missing('计分步长异常')
      value = Math.min(max, Math.floor(n / +(rate[1] || 1)) * +rate[2])
    } else {
      const met = tiers.filter(([, op, threshold, suffix]) =>
        /^(不足|少于|低于)$/.test(op)
          ? n < +threshold
          : op === '≤' || suffix === '以下'
            ? n <= +threshold
            : op === '超过'
              ? n > +threshold
              : n >= +threshold
      )
      if (!met.length) return missing('当前数量没有对应的明确得分档')
      value = Math.max(...met.map((t) => +t[4]))
    }
  } else {
    const c = constraint(text)
    const vals = c ? fragments.flatMap(quantities).filter((q) => q.dim === c.dim) : []
    const award = text.match(/(?:得|计|加)(\d+(?:\.\d+)?)分(?!钟)/)
    if (!c || !award || !vals.length || new Set(vals.map((v) => v.op + v.n)).size > 1)
      return missing('未匹配唯一可确定的客观条件')
    const bands = text.split(/[,;。]/).flatMap((part) => {
      const awarded = part.match(/(?:得|计|加)(\d+(?:\.\d+)?)分(?!钟)/)
      const test = constraint(part)
      return awarded && test && ['正偏离', '无偏离'].includes(test.judge(vals[0]))
        ? [+awarded[1]]
        : []
    })
    if (bands.length) value = Math.max(...bands)
    else if (
      ['正偏离', '无偏离'].includes(c.judge(vals[0])) &&
      Array.from(text.matchAll(points)).length === 1
    )
      value = +award[1]
    else return missing('没有适用的明确得分档')
  }
  if (contracts && value > 0) {
    const documents = contractProof(bidRows, evidence, counts[0], proof.includes('验收证明'))
    if (!documents) return unverified('无法按合同编号逐项核对业绩及佐证材料，请人工复核')
    for (const row of documents) if (!evidence.includes(row)) evidence.push(row)
  }
  if (value > max || !Number.isFinite(value)) return missing('分档与满分不一致')
  return finish(
    round(value),
    '按原文条件核算，当前 ' + value + ' 分',
    value < max
      ? '距最高档差 ' + round(max - value) + ' 分，请核实可补充的业绩、人员或证明'
      : '已达到列明上限，仍需核对原件'
  )
}
export function score(tenderRows, bidRows, linked) {
  const items = new Map()
  for (const row of tenderRows.filter(readable)) {
    const key = scoreKey(row)
    const previous = items.get(key)
    if (previous) {
      previous.sources ??= [previous.source]
      previous.sources.push(row)
      continue
    }
    const result = assess(row, linked ? [...(linked.get(key)?.values() || [])] : bidRows)
    if (result) items.set(key, result)
  }
  return [...items.values()]
}
// Partial subtotal of computable rows only. No computable rows is different from zero.
export function total(scores) {
  const values = scores
    .map((s) => s.manual ?? s.value)
    .filter((n, i) => Number.isFinite(n) && n >= 0 && (scores[i].max == null || n <= scores[i].max))
  return values.length ? round(values.reduce((a, b) => a + b, 0)) : null
}
