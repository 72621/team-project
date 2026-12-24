import { conditionText } from './parse.js'
import { norm, readable, quantities, constraint, assess } from './score.js'
import { matchesPersonnelRule, personnelEvidence, personnelRole } from './personnel.js'
const OK = '符合要求',
  FAIL = '不符合要求',
  MISS = '证据不足',
  ASK = '待人工确认',
  OFF = '不适用',
  ERR = '检查失败'
const NEG = '负偏离',
  CROSS = '跨册一致性',
  VIS = '评分点可见性',
  TOP = '最高分档',
  TEXT = '文字质量',
  VETO = '废标项'
const split = (s) =>
  String(s || '')
    .split(/[,，、;；|]/)
    .map(norm)
    .filter(Boolean)
const enabled = (r) => r.enabled !== false && r.priority !== OFF
export function select(rules, config = {}) {
  return rules.filter(
    (r) =>
      enabled(r) &&
      (config.mode === '专项'
        ? ['全部', r.category].includes(config.category)
        : config.mode === '自定义'
          ? r.origin === '自定义'
          : true)
  )
}
const context = (r) => norm([r.file, r.kind, r.chapter, r.text].join(' '))
const unique = (a) => [...new Set(a.filter(Boolean))]
const table = [
  ['IPv6', /ipv6/],
  ['IPv4', /ipv4/],
  ['质保期', /质保|保修|免费维护/],
  ['响应时间', /响应时|故障响应|内响应|报障响应/],
  ['恢复时间', /故障恢复|恢复时间|恢复时限|故障修复|修复时限|修复时间|内恢复/],
  ['到场时间', /到场时间|到场时限|内到场/],
  ['交付期', /工期|交货期|交付|完工/],
  ['服务期限', /服务期|服务期限/],
  ['带宽', /带宽|吞吐量/],
  ['付款条件', /付款|支付/],
  ['可用率', /可用率|可用性/],
  ['时延', /时延|延迟/],
  ['项目编号', /项目编号|招标编号/],
  ['项目名称', /项目名称|工程名称/],
  ['投标人', /投标人|公司名称/],
  ['项目经理', /项目经理|项目负责人/],
  ['姓名', /姓名|人员名称/],
  ['型号', /型号/],
  ['品牌', /品牌/],
  ['设备数量', /设备数量|设备共/],
  ['功耗', /功耗|功率/],
  ['容量', /容量|内存/],
  ['频率', /频率|主频/],
  ['日志留存', /日志/],
  ['培训', /培训/],
  ['案例', /业绩|案例/],
  ['资质', /资质|许可证|营业执照/],
]
function aliases(rule) {
  const fields = split(rule.fields)
  const find = (s) => table.filter(([, re]) => re.test(s))
  let list = find(norm(rule.name))
  if (!list.length) list = find(fields.join(','))
  if (!list.length) list = find(norm(rule.standard))
  if (list.length) return list
  return unique([...fields, norm(rule.name).replace(/审查|检查|核对|核验|要求|一致性|专项/g, '')])
    .filter(Boolean)
    .map((k) => [k, { test: (t) => t.includes(k) }])
}
const meta = (s) => s.replace(/文件$|册$/, '')
function scoped(row, scope) {
  const key = meta(scope)
  return meta(norm(row.kind)) === key || norm(row.file + ' ' + row.chapter).includes(key)
}
const inScope = (r, scopes) =>
  !scopes.length || scopes.includes('全部') || scopes.some((k) => scoped(r, k))
const denied =
  /不支持|无法支持|不能支持|未支持|不提供|不予提供|未能提供|不予承诺|不具备支持能力|不具备|不承诺|无法满足|不响应|未提供|没有提供|无此|不符合|不满足|未响应|无法提供|缺少|未取得|未附/
const veto = /废标|否决(?:其)?投标|投标(?:文件)?无效|无效投标|不予受理|作无效处理|予以否决/
function object(r) {
  const s = norm(r.chapter + '，' + r.text)
  return (
    s.match(/(?:适用范围|服务范围|设备名称|设备编号|设备对象)[:：]([^，,。;|]+)/)?.[1] ||
    s.match(
      /(?:核心|接入|汇聚)?(?:交换机|路由器|防火墙|服务器|摄像头|光模块)[a-z]?|(?:主链路|备用链路|备链路|硬件|软件|整机|配件|主机|电池|一线|二线|驻场|远程|[a-z甲乙]区|[一二三]级故障|设备[a-z甲乙])/
    )?.[0] ||
    ''
  )
}
function value(r, re) {
  const text = norm(r.text)
  const index = text.search(re)
  const after = index < 0 ? text : text.slice(index)
  const q =
    quantities(after.split(/[,。;|]/)[0])[0] ||
    (index > 0
      ? quantities(
          text
            .slice(0, index)
            .split(/[,。;|]/)
            .at(-1)
        ).at(-1)
      : null)
  if (q) return { id: q.dim + q.op + q.n, label: (q.op === '=' ? '' : q.op) + q.label, q }
  const s = after
    .replace(re, '')
    .replace(/^(?:时间|期限|期|为|是|[:=])+/, '')
    .split(/[,。;|]/)[0]
  return s ? { id: s, label: s } : null
}
function dateTokens(t) {
  const text = norm(t)
  return Array.from(
    text.matchAll(/((?:19|20)\d\d)[年./-](\d{1,2})[月./-](\d{1,2})日?(?:(\d{1,2}):(\d{2}))?/g),
    (m) => {
      const [, year, month, day, h = '0', min = '0'] = m
      const ms = Date.UTC(+year, +month - 1, +day, +h, +min)
      const d = new Date(ms)
      const valid =
        d.getUTCFullYear() === +year &&
        d.getUTCMonth() + 1 === +month &&
        d.getUTCDate() === +day &&
        +h < 24 &&
        +min < 60
      return { ms: valid ? ms : null, label: m[0], index: m.index }
    }
  )
}
const dateKinds = [
  ['元数据', /元数据|创建时间|修改时间/],
  ['打印', /打印|印刷/],
  ['生成', /生成|出具/],
  ['查询', /查询|网页显示|网页日期/],
  ['截止', /投标截止|递交截止/],
  ['开标', /开标/],
  ['公告', /公告|发布/],
  ['获取', /获取|领取/],
  ['有效期', /有效期|到期|截止有效|有效至/],
  ['落款', /落款/],
  ['合同', /合同/],
]
function dates(rows) {
  return rows.flatMap((r) => {
    const t = norm(r.text)
    let start = 0,
      kind = ''
    return dateTokens(t).map((d) => {
      const prefix = t.slice(start, d.index)
      const labels = dateKinds.flatMap(([name, re]) =>
        Array.from(prefix.matchAll(new RegExp(re, 'g')), (m) => [name, m.index])
      )
      kind =
        labels.sort((a, b) => b[1] - a[1])[0]?.[0] ||
        kind ||
        dateKinds.find(([, re]) => re.test(norm(r.chapter + ' ' + r.file)))?.[0] ||
        ''
      start = d.index + d.label.length
      return { ...d, kind, r }
    })
  })
}
const byKind = (ds, k) => ds.filter((d) => d.kind === k && d.ms !== null)
function ruleDate(name) {
  if (/生成/.test(name)) return ['生成']
  if (/打印/.test(name)) return ['打印']
  if (/查询|网页/.test(name)) return ['查询']
  return []
}
function dateCheck(ctx) {
  const { s, rows, tender, emit } = ctx
  const bid = dates(rows),
    base = dates(tender)
  const keys = dateKinds.filter(([k, re]) => k !== '元数据' && re.test(s)).map(([k]) => k)
  const requested = ruleDate(ctx.rule.name)
  const target =
    requested.length === 1 && !/企业信誉查询|查询.*打印|打印.*查询/.test(ctx.rule.name)
      ? requested
      : keys.filter((k) => ['查询', '打印', '生成'].includes(k))
  const selected = target.length ? target : keys.slice(0, 1)
  const times = []
  for (const k of selected) {
    const found = byKind(bid, k)
    const evidence = unique(found.map((d) => d.r))
    const id = '日期/' + k
    if (!found.length) {
      emit(NEG, MISS, '缺少可识别的' + k + '日期，不能用其他时间替代', [], id)
      continue
    }
    times.push(...found)
    const boundary = s.match(
      /(公告|开标|投标截止|递交截止)(?:发布)?(?:日|日期|时间)?(?:前|后|起|当日)/
    )?.[1]
    const anchors = boundary ? byKind(base, boundary.includes('截止') ? '截止' : boundary) : []
    if (new Set(anchors.map((d) => d.ms)).size > 1) {
      emit(
        NEG,
        ASK,
        '招标日期与补遗日期存在冲突',
        unique([...evidence, ...anchors.map((d) => d.r)]),
        id
      )
      continue
    }
    const anchor = anchors[0]
    const spans = dateTokens(ctx.standard).filter((d) => d.ms !== null)
    const local = byKind(dates([{ text: ctx.standard }]), k)
    const limit =
      anchor ||
      local[0] ||
      (!local.length && target.length > 1 && spans.length > 1 ? null : spans[0]) ||
      byKind(base, k)[0]
    if (!limit) {
      emit(NEG, ASK, '没有明确的' + k + '时间界限', evidence, id)
      continue
    }
    const before = /不得晚于|不晚于|最迟|之前|前\d+天|截至|截止日?前/.test(s)
    const after = /不得早于|不早于|之后|起|以来|以?后|当日及以后/.test(s)
    const days = +(s.match(/(?:前|后)(\d+)天/)?.[1] || 0)
    let lo = before ? -Infinity : limit.ms,
      hi = before || !after ? limit.ms : Infinity
    if (days && anchor) {
      lo = before ? limit.ms - days * 86400000 : limit.ms
      hi = before ? limit.ms : limit.ms + days * 86400000
    }
    if (spans.length === 2 && target.length <= 1 && /至|之间|到|~/.test(ctx.standard)) {
      lo = spans[0].ms
      hi = spans[1].ms
    }
    if (/之后|晚于/.test(s) && !/(?:不|不得)晚于|含当日/.test(s) && !before) lo += 1
    if (/之前|早于/.test(s) && !/(?:不|不得)早于|含当日/.test(s) && before) hi -= 1
    const bad = found.some((x) => x.ms < lo || x.ms > hi)
    emit(
      NEG,
      bad ? FAIL : OK,
      k + '日期 ' + found.map((x) => x.label).join('、') + '，核对边界 ' + limit.label,
      unique([...evidence, anchor?.r]),
      id
    )
  }
  if (target.length > 1 && new Set(times.map((t) => t.kind)).size > 1) {
    const different = new Set(times.map((t) => t.ms)).size > 1
    emit(
      CROSS,
      different ? (/须一致|必须相同/.test(s) ? FAIL : ASK) : OK,
      times.map((x) => x.kind + ' ' + x.label).join('，') + '。各日期分别核验',
      unique(times.map((x) => x.r)),
      '时间对照'
    )
  }
  if (!selected.length) emit(NEG, ASK, '未明确应核对的日期类型', [])
}
function personCheck(ctx) {
  const { s, rows, tender, emit, standard } = ctx
  const role = personnelRole(s)
  const { people, certificates, evidence: roster } = personnelEvidence(rows, role)
  const category = /得分|计分|\d分(?!钟)/.test(standard) ? VIS : NEG
  if (!people.size)
    return emit(
      category,
      MISS,
      roster.length
        ? '已定位' + role + '相关材料，未能将姓名、岗位与本人证明对应，请核对人员表及附件'
        : '未定位到' + role + '的姓名、岗位或对应证明',
      roster,
      '人员'
    )
  const count = s.match(/(?:至少|不少于|配备)(\d+)(?:人|名)/)
  if (count)
    emit(
      category,
      people.size < +count[1] ? MISS : OK,
      '已定位人员 ' + people.size + '，要求 ' + count[1],
      roster,
      '人员数量'
    )
  const required = unique(
    s.match(
      /(?:一|二)级(?:注册)?建造师|注册安全工程师|[中高]级工程师|网络工程师|信息系统项目管理师|pmp|cisp|itil|ccie|通信与广电|机电工程|电子信息/g
    ) || []
  )
  const baseline = dates(tender)
  const ref =
    byKind(baseline, '截止')[0] || byKind(baseline, '开标')[0] || dateTokens(ctx.standard)[0]
  for (const [name, refs] of people) {
    const matched = (certificates.get(name) || []).filter((r) => !denied.test(r.text))
    const evidence = unique([...refs, ...matched])
    const id = '人员/' + name
    if (!matched.length) {
      emit(category, MISS, name + ' 缺少本人对应证书，其他人员证书不可替代', evidence, id)
      continue
    }
    if (category === VIS || /中级工程师.*高级工程师|高级工程师.*中级工程师/.test(standard)) {
      emit(category, ASK, name + ' 的证书等级、专业及适用分档需人工核对', evidence, id)
      continue
    }
    const certs = matched.filter((r) => required.every((k) => norm(r.text).includes(k)))
    if (!certs.length) {
      const conflict = matched.some((r) =>
        /[一二]级(?:注册)?建造师|[初中高]级工程师|项目管理师|网络工程师/.test(norm(r.text))
      )
      emit(
        category,
        conflict ? FAIL : MISS,
        name +
          (conflict ? ' 证书记载与要求不符，要求为' : ' 未找到明确记载，要求为') +
          required.join('、'),
        evidence,
        id
      )
      continue
    }
    const expiry = certs.flatMap((r) => byKind(dates([r]), '有效期').slice(-1))
    const expired =
      certs.every((r) => expiredText(r.text)) ||
      (ref?.ms != null && expiry.length && expiry.every((d) => d.ms < ref.ms))
    let state = expired
      ? FAIL
      : !expiry.length && /有效|到期/.test(s)
        ? MISS
        : expiry.length && !ref
          ? ASK
          : OK
    if (!expired && !required.length && !/有效|到期/.test(s)) state = ASK
    if (!expired && ref && ref.ms === null) state = ASK
    emit(
      NEG,
      state,
      name +
        ' ' +
        (expired ? '证书已过期' : '仅核对证书记载，未验证真实性') +
        '；有效期 ' +
        (expiry.map((d) => d.label).join('、') || '未定位') +
        '，基准 ' +
        (ref?.label || '未提供'),
      unique([...evidence, ref?.r]),
      id
    )
  }
}
const model = (r) => norm(r.text).match(/型号(?:为|是)?[:=]?([a-z0-9][a-z0-9._/-]*)/i)?.[1]
function deviceCheck(ctx) {
  const { rows, standard, emit } = ctx
  const reports = rows.filter(
    (r) => /检测报告|检验报告|测试报告|实测|检测结果/.test(context(r)) && !denied.test(r.text)
  )
  const offers = rows.filter(
    (r) => !reports.includes(r) && /型号|设备|技术|参数|产品/.test(context(r))
  )
  const devices = [...new Set(offers.map(object))]
  const requirements = quantities(standard)
  const constraints = standard
    .split(/[，,；;。]/)
    .map(constraint)
    .filter(Boolean)
  const wanted = model({ text: standard })
  for (const device of devices.length ? devices : ['']) {
    const group = offers.filter((r) => object(r) === device)
    const ids = unique(group.map(model))
    const id = '设备/' + device
    const proof = reports.filter(
      (r) => object(r) === device || (!object(r) && (devices.length <= 1 || ids.includes(model(r))))
    )
    const evidence = [...group, ...proof]
    const models = unique(proof.map(model))
    if (!ids.length || !models.length) {
      emit(NEG, MISS, '缺少设备型号或对应检测报告', evidence, id)
      continue
    }
    if (ids.length !== 1 || models.some((x) => x !== ids[0]) || (wanted && wanted !== ids[0])) {
      emit(
        CROSS,
        FAIL,
        '应答型号 ' +
          ids.join('、') +
          '，报告型号 ' +
          models.join('、') +
          '，招标指定 ' +
          (wanted || '未指定'),
        evidence,
        id
      )
      continue
    }
    emit(
      CROSS,
      !requirements.length && /参数|指标|性能/.test(standard) ? ASK : OK,
      '应答与报告型号一致 ' + ids[0],
      evidence,
      id
    )
    if (!requirements.length) continue
    for (const [i, c] of constraints.entries()) {
      const param = table.find(([, re]) => re.test(c.label) && !re.test('型号'))
      const data = (rs) =>
        rs
          .flatMap((r) =>
            norm(r.text)
              .split(/[,;。|]/)
              .flatMap((part) => (param && !param[1].test(part) ? [] : quantities(part)))
          )
          .filter((v) => v.dim === c.dim)
      const a = data(group),
        b = data(proof)
      const verdicts = [...a, ...b].map((v) => c.judge(v))
      const bad = verdicts.includes('负偏离')
      const unsupported = a.some(
        (x) => !b.some((y) => (c.max !== null && c.min === null ? y.n <= x.n : y.n >= x.n))
      )
      emit(
        NEG,
        bad
          ? FAIL
          : !a.length || !b.length
            ? MISS
            : unsupported || verdicts.includes(null)
              ? ASK
              : OK,
        '要求 ' +
          c.label +
          '，型号 ' +
          ids[0] +
          '，应答 ' +
          (a.map((v) => v.label).join('/') || '缺失') +
          '，报告 ' +
          (b.map((v) => v.label).join('/') || '缺失') +
          (unsupported ? '，报告未充分支持承诺' : ''),
        evidence,
        id + '/' + (param?.[0] || c.dim) + '/' + i
      )
    }
  }
}
function templateCheck(ctx) {
  const { s, rule, rows, emit } = ctx
  const template = rows.filter((r) => /模板|格式|承诺函|投标函|表格|授权书/.test(context(r)))
  const fields = split(
    (rule.fields !== rule.name && rule.fields) ||
      s.match(/(?:字段|列名|表头|须包含|必须包含|必填)[:为]?([^。;]+)/)?.[1]
  )
  const fixed = s.match(/(?:固定文字|不得修改|固定标题|固定承诺)[:为]?["“《]?([^”"》;。]+)/)?.[1]
  const matches = template.length
    ? template
    : rows.filter((r) => fields.some((f) => norm(r.text).includes(f)))
  if (!matches.length) return emit(NEG, MISS, '未定位到固定格式文件', [], '模板')
  const body = matches.map((r) => norm(r.text)).join('|')
  const missing = fields.filter((f) => !body.includes(f))
  const blank = fields.filter(
    (f) => body.includes(f) && /^[:=](?:[_…]*)(?:[,;。|]|$)/.test(body.split(f)[1])
  )
  const size = s.match(/(\d+)行(\d+)列/)
  const grid = matches.filter((r) => /[|\t]/.test(r.text))
  const shape =
    size &&
    (grid.length !== +size[1] || grid.some((r) => r.text.split(/[|\t]/).length !== +size[2]))
  const notes = /填写说明|请在此|请删除|示例文字/.test(body)
  const issues = [
    missing.length ? '缺少字段 ' + missing.join('、') : '',
    blank.length ? '空白字段 ' + blank.join('、') : '',
    fixed && !body.includes(fixed) ? '固定文字或标题发生变化' : '',
    shape ? '表格行列不符' : '',
    notes ? '保留模板说明' : '',
  ].filter(Boolean)
  const visual = /签字|签名|盖章|公章/.test(s)
  emit(
    NEG,
    issues.length ? FAIL : visual || (!fields.length && !fixed && !size) ? ASK : OK,
    issues.join('，') ||
      (visual
        ? '签章位置及真实性需查看原件'
        : '已核对可提取的固定文字及字段，填写区内容未作固定值比较'),
    matches,
    '模板'
  )
}
function textCheck(ctx) {
  const { s, tender, rows, emit } = ctx
  const target = /质量保证|质保方案/.test(s)
    ? rows.filter((r) => /质量保证|质保方案/.test(context(r)))
    : rows
  if (!target.length) return emit(TEXT, MISS, '缺少待核对的正文', [])
  const labels = ['项目名称', '投标人名称', '公司名称', '项目编号']
  const names = (rs) =>
    rs.flatMap((r) =>
      labels
        .map((k) => [
          k,
          norm(r.text)
            .split(k + ':')[1]
            ?.split(/[,;。|]/)[0],
          r,
        ])
        .filter((x) => x[1])
    )
  const expected = names(tender)
  const observed = names(target)
  const title = expected.find((x) => x[0] === '项目名称')?.[1]
  const errors = [],
    seen = new Map(),
    chapters = new Map()
  for (const r of target) {
    const t = norm(r.text)
    const mark = t.match(
      /待补充|待填写|待定|xxx+|_{3,}|[，。!?]{2,}|的的|进行进行|投彪|保正|质最|填写说明|请删除|此处填写|某某项目|其他项目残留|[|]{2,}/
    )
    if (mark) errors.push([r, '文字或占位异常 ' + mark[0]])
    if (dateTokens(t).some((d) => d.ms === null)) errors.push([r, '日期无效'])
    if (t.length >= 12 && seen.has(t)) errors.push([r, '重复段落'], [seen.get(t), '重复原文'])
    seen.set(t, r)
    const chapter = t.match(/^第(\d+)章/)
    if (chapter) {
      const prev = chapters.get(r.file)
      if (prev && +chapter[1] !== prev + 1) errors.push([r, '章节编号异常'])
      chapters.set(r.file, +chapter[1])
    }
    if (
      title &&
      !t.includes(title) &&
      /[\u4e00-\u9fffA-Za-z0-9]{2,}(?:建设|改造|工程|升级|采购)项目/.test(t)
    )
      errors.push([r, '疑似残留其他项目名称，请核对 ' + title])
  }
  for (const [key, name, source] of expected)
    for (const [field, other, r] of observed)
      if (key === field && name !== other)
        errors.push([r, key + '不符，招标为 ' + name], [source, '招标依据'])
  const generic =
    /针对性|残留|质量保证/.test(s) && (!title || !target.some((r) => norm(r.text).includes(title)))
  emit(
    TEXT,
    errors.length ? FAIL : generic ? ASK : OK,
    unique(errors.map((x) => x[1])).join('，') ||
      (generic ? '缺少本项目特征，需人工核实通用表述' : '未发现已定义的文字异常'),
    errors.length ? unique(errors.map((x) => x[0])) : target
  )
}
function visibility(ctx) {
  const { rule, rows, emit, s } = ctx
  const headings = /一级标题|章节标题/.test(s)
  const proofNames = norm(rule.standard).match(
    /检测报告|检验报告|营业执照|财务报告|合同复印件|验收证明|社保证明|承诺函|授权书|资质证书|资格证书|审计报告/g
  )
  const titles = split(
    (rule.fields !== rule.name && rule.fields) ||
      (!headings && proofNames?.join(',')) ||
      norm(rule.standard).match(
        /(?:一级标题|章节标题|评分点|证明材料)[:为“《]?([^”》;。]+)/
      )?.[1] ||
      rule.name
  )
  for (const name of titles) {
    const head = rows.filter(
      (r) =>
        norm(r.chapter).includes(name) ||
        norm(r.text).replace(/^(?:第.{1,5}章|[一二三四五六七八九十\d]+[、.])/, '') === name
    )
    const hits = rows.filter(
      (r) =>
        head.includes(r) ||
        norm(r.text).includes(name) ||
        (!headings && norm(r.file).includes(name))
    )
    const body = hits.filter(
      (r) =>
        norm(r.text)
          .replace(name, '')
          .replace(/^(?:第.{1,5}章|[一二三四五六七八九十\d]+[、.])/, '').length >= 3 &&
        !denied.test(r.text)
    )
    const scattered = new Set(body.map((r) => [r.file, r.chapter].join('/'))).size > 1
    const absent = headings && !head.length
    emit(
      VIS,
      !rows.length ? MISS : absent ? FAIL : !body.length ? MISS : scattered ? ASK : OK,
      name +
        (absent
          ? ' 缺少规定标题'
          : !hits.length
            ? ' 未定位'
            : !body.length
              ? ' 仅有标题或缺少实质证明'
              : scattered
                ? ' 证据分散，需核对完整性'
                : ' 已定位正文'),
      hits,
      '可见性/' + name
    )
  }
}

const expiredText = (text) =>
  /(?:已过期|已失效|已注销|被吊销|已到期|证书过期)/.test(
    norm(text).replace(/未过期|未失效|尚未到期/g, '')
  )
function certificateCheck({ standard, rows, tender, emit }) {
  const label =
    standard.match(/(?:质量|环境|职业健康安全|信息安全)管理体系认证|iso\s?\d+/i)?.[0] || '认证证书'
  const hits = rows.filter((r) => norm(r.text).includes(label))
  const cutoff = byKind(dates(tender), '截止')[0] || byKind(dates(tender), '开标')[0]
  const states = hits.map((r) => {
    if (expiredText(r.text) || denied.test(r.text)) return FAIL
    const end = byKind(dates([r]), '有效期').at(-1)
    if (end?.ms != null && cutoff?.ms != null) return end.ms < cutoff.ms ? FAIL : OK
    return ASK
  })
  const status = !hits.length
    ? MISS
    : states.every((s) => s === FAIL)
      ? FAIL
      : states.every((s) => s === OK)
        ? OK
        : ASK
  emit(
    NEG,
    status,
    label +
      {
        [FAIL]: ' 已过期或明确未提供',
        [OK]: ' 截止日处于有效期内，仍需核实真伪',
        [ASK]: ' 有效期或适用证据需核实',
        [MISS]: ' 未找到对应证书',
      }[status],
    unique([...hits, cutoff?.r]),
    label
  )
}
// Evaluate only the portion describing the field. Preserve the full row as evidence.
function segments(text, re) {
  return norm(text)
    .split(
      /[,;。|]|(?:并且|以及|且|同时|但|而)(?=.{0,10}(?:不|未|支持|恢复|响应|功耗|带宽|内存|时延|到场))/
    )
    .filter((t) => re.test(t))
}
function featureCheck({ standard, rows, emit }) {
  const features = unique(standard.match(/ipv[46]/g) || [])
  for (const name of features) {
    const hits = rows.filter((r) => norm(r.text).includes(name))
    const states = hits.flatMap((r) =>
      segments(r.text, new RegExp(name)).map((t) => {
        if (/并非不支持|不是不支持|尚待|待确认|计划支持|拟支持|暂未确认|可能|是否/.test(t))
          return ASK
        if (denied.test(t) || /不兼容|未实现/.test(t)) return FAIL
        return /支持|兼容|已实现/.test(t) ? OK : ASK
      })
    )
    const status = !hits.length
      ? MISS
      : /不支持|不兼容|无需支持|不得支持/.test(standard)
        ? ASK
        : states.includes(FAIL)
          ? FAIL
          : states.length && states.every((x) => x === OK)
            ? OK
            : ASK
    emit(
      NEG,
      status,
      name.toUpperCase() +
        ' ' +
        { [FAIL]: '存在否定应答', [OK]: '明确支持', [ASK]: '未明确承诺', [MISS]: '未找到应答' }[
          status
        ],
      hits,
      name
    )
  }
}
function compareFields(ctx) {
  const { rule, s, rows, emit, scopes, standard, tender } = ctx
  const cross = /跨册|跨文件|跨章节|口径|一致性|完全一致|各册一致|保持一致/.test(s)
  const keys = aliases(rule).filter(
    ([name]) => !/^IPv[46]$/.test(name) || !/支持|兼容/.test(standard)
  )
  for (const [field, re] of keys) {
    const category = cross ? CROSS : NEG
    const bind = (row) =>
      segments(row.text, re).map((text) => ({
        row,
        text,
        group: object({ chapter: '', text }) || object(row),
      }))
    const hits = rows.flatMap(bind)
    const references = tender.flatMap(bind)
    const declared = bind({ text: standard, chapter: rule.source?.chapter || '' })
    const wanted = unique(declared.map((d) => d.group))
    const groups = wanted.length ? wanted : [...new Set(hits.map((d) => d.group))]
    for (const group of groups.length ? groups : ['']) {
      const relevant = hits.filter((d) => d.group === group).map((d) => d.text)
      const fields = unique(hits.filter((d) => d.group === group).map((d) => d.row))
      const matching = references.filter((d) => !d.group || d.group === group)
      const refs = unique(matching.map((d) => d.row))
      const anchor = matching.find((d) => constraint(d.text))
      const own = declared.find((d) => (!d.group || d.group === group) && constraint(d.text))
      const limit =
        constraint(own?.text || (keys.length === 1 && !declared.length ? standard : '')) ||
        (anchor && constraint(anchor.text))
      const evidence = unique([...fields, anchor?.row])
      const id = [field, group].join('/')
      const values = relevant.map((text) => value({ text }, re)).filter(Boolean)
      const scopeGap = scopes.filter((k) => k !== '全部' && !fields.some((r) => scoped(r, k)))
      if (!fields.length) {
        emit(category, MISS, field + ' 未应答或未识别', [], id)
        continue
      }
      if (cross) {
        const distinct = unique(values.map((v) => v.id))
        const enough =
          values.length >= 2 &&
          !scopeGap.length &&
          new Set(fields.map((r) => [r.file, r.chapter, r.loc].join('/'))).size > 1
        emit(
          CROSS,
          distinct.length > 1 ? FAIL : !enough ? MISS : OK,
          field +
            (group ? ' ' + group : '') +
            (distinct.length > 1
              ? ' 口径冲突 '
              : !enough
                ? ' 对照证据不足 ' + scopeGap.join('、')
                : ' 一致 ') +
            values.map((v) => v.label).join(' / '),
          fields,
          id
        )
        if (!constraint(standard)) continue
      }
      const slot = cross ? id + '/条件' : id
      const conditions = unique(
        matching
          .map((d) => constraint(d.text))
          .filter(Boolean)
          .map((c) => [c.dim, c.min, c.max].join('/'))
      )
      if (
        conditions.length > 1 ||
        (rule.origin === '自定义' &&
          limit &&
          conditions.length &&
          !conditions.includes([limit.dim, limit.min, limit.max].join('/')))
      ) {
        emit(
          NEG,
          ASK,
          '招标依据或自定义条件存在冲突，需确认适用条款',
          unique([...refs, ...fields]),
          slot
        )
        continue
      }
      if (relevant.some((t) => /并非不|不是不|尚待确认|待核实|预计可|拟承诺/.test(t))) {
        emit(NEG, ASK, field + ' 承诺存在歧义，请核实', fields, slot)
        continue
      }
      if (relevant.some((t) => denied.test(t))) {
        emit(NEG, FAIL, field + ' 明确未满足要求', fields, slot)
        continue
      }
      if (limit) {
        const labels = values.map((v) => (v.q ? limit.judge(v.q) : null))
        const bad = labels.includes('负偏离')
        const ambiguous = values.some((v) => v.q?.dim === limit.dim && limit.judge(v.q) === null)
        const missing = labels.length < relevant.length || labels.includes(null)
        emit(
          NEG,
          bad ? FAIL : ambiguous ? ASK : missing ? MISS : OK,
          field +
            ' ' +
            (bad
              ? '负偏离'
              : ambiguous
                ? '承诺范围不足以判定'
                : missing
                  ? '缺少同量纲数值'
                  : unique(labels).join('、')) +
            '，依据 ' +
            limit.label +
            '，应答 ' +
            values.map((v) => v.label).join('、'),
          evidence,
          slot
        )
      } else {
        const standardValue = value({ text: standard }, re)?.label
        const match =
          standardValue &&
          standard.search(re) >= 0 &&
          fields.every((r) => norm(r.text).includes(standardValue))
        const explicit =
          /^(?:项目名称|项目编号|投标人|品牌|型号)$/.test(field) && standard.includes(':')
        emit(
          NEG,
          match ? OK : explicit ? FAIL : ASK,
          field +
            (match ? ' 与原文一致' : explicit ? ' 与原文不符' : ' 有相关文字，需核对具体条件'),
          fields,
          slot
        )
      }
    }
  }
}
export function check(rule, bidRows, tenderRows = []) {
  const out = []
  // Parser built-ins contain a topic and no source. Bind the actual tender
  // clauses without editing the shared rule, or inventing a threshold.
  if (
    rule?.origin === '内置' &&
    !rule.source &&
    enabled(rule) &&
    Array.isArray(tenderRows) &&
    (!rule.standard || rule.standard === rule.name)
  ) {
    const topics = [
      [/模板|格式/, /模板|格式|表头|固定文字/],
      [/财务/, /财务|审计报告/],
      [/查询|网页|打印|生成|信誉/, /信用|查询|打印|报告生成/],
      [/一级标题/, /一级标题/],
      [/评分|评标|最高分档/, /\d分(?!钟|贝)/],
      [/证明材料/, /须提供|必须提供|证明材料/],
      [/检测报告/, /检测报告|实测/],
      [/技术参数|技术应答/, /带宽|吞吐量|延迟|时延|功耗|内存|技术参数/],
      [/商务要求/, /付款|质保|保修|交付|工期|服务期|响应时间/],
      [/企业资格|资质|资格审查/, /资质|资格|营业执照/],
      [/设备品牌|设备数量/, /品牌|型号|设备数量/],
    ]
    const pattern =
      rule.category === '人员'
        ? { test: (text) => matchesPersonnelRule(rule.name, text) }
        : topics.find(([name]) => name.test(rule.name))?.[1]
    if (pattern) {
      const matched = unique(tenderRows.filter((r) => readable(r) && pattern.test(norm(r.text))))
      if (matched.length) {
        const byText = new Map(
          matched.map((r) => [
            JSON.stringify([conditionText(r.chapter || ''), conditionText(r.text)]),
            r,
          ])
        )
        return [...byText].flatMap(([subject, source]) => {
          const child = { ...rule, source, standard: source.text }
          if (/评分|最高分档|评标/.test(rule.name)) child.name = '评分标准'
          return check(child, bidRows, tenderRows).map((item) => ({
            ...item,
            rule: { ...rule, source },
            key: JSON.stringify([subject, item.key]),
          }))
        })
      }
    }
  }
  const standard = norm(rule.standard || rule.source?.text || '')
  const s = norm([rule.name, standard, rule.fields].join(';'))
  const source = rule.source
  const deny =
    source &&
    readable(source) &&
    veto.test(source.text) &&
    !/不(?:作为|构成|予)废标|不否决/.test(source.text) &&
    rule.origin !== '自定义'
  const scopes = split(rule.scope)
  function emit(category, status, reason, evidence = [], slot = '主体') {
    if (deny && [FAIL, MISS].includes(status)) category = VETO
    const advice =
      status === OK
        ? '保留本次核验依据'
        : status === OFF
          ? '本次未执行'
          : status === ERR
            ? '核对输入并重新运行'
            : status === MISS
              ? '补齐对应证明并重新核验'
              : status === ASK
                ? '对照原件和适用条件人工确认'
                : {
                    [NEG]: '核实履约条件后修订应答，无法满足时如实列明偏离',
                    [TEXT]: '核对原文，清除误植及模板残留',
                    [CROSS]: '逐册核实并统一同一对象的口径',
                    [VETO]: '优先复核否决条款和证明材料，提交前由负责人确认',
                    [TOP]: '按最高档条件补充真实证明',
                    [VIS]: '补齐标题、逐项应答及证明索引',
                  }[category]
    const level =
      status === OK || status === OFF
        ? '低'
        : category === VETO || rule.priority === '必查' || (status === FAIL && category === NEG)
          ? '高'
          : category === TEXT
            ? '低'
            : '中'
    out.push({
      slot,
      key: JSON.stringify([rule.id || rule.name, slot]),
      title: rule.name,
      rule,
      category,
      level,
      status,
      reason,
      impact:
        category === VETO
          ? '存在潜在否决风险，须人工复核'
          : status === OK
            ? '已核对所列条件'
            : category === TOP || category === VIS
              ? '可能影响得分'
              : '需复核响应完整性',
      advice,
      evidence: unique([source, ...evidence]),
      review: '',
    })
  }
  try {
    if (!enabled(rule)) emit(NEG, OFF, '规则已停用或不适用')
    else if (source && !readable(source)) emit(NEG, MISS, '招标依据无法识别，需复核原件')
    else if (!Array.isArray(bidRows) || !Array.isArray(tenderRows)) emit(NEG, ERR, '输入应为行数组')
    else {
      const needsOffer = rule.category === '技术' && scopes.includes('检测报告')
      const scopedRows = bidRows.filter(
        (r) => r && (inScope(r, scopes) || (needsOffer && /技术|设备证明|投标文件/.test(r.kind)))
      )
      const rows = scopedRows.filter(readable),
        tender = tenderRows.filter(readable)
      const ctx = { rule, s, rows, tender, standard, emit, scopes }
      const n = norm(rule.name)
      if (/认证证书|体系认证/.test(standard) && rule.category !== '人员') certificateCheck(ctx)
      else if (/ipv[46]/.test(standard) && /支持|兼容/.test(standard) && rule.category !== '评分') {
        featureCheck(ctx)
        if (quantities(standard).length) compareFields(ctx)
      } else if (rule.supplement) compareFields(ctx)
      else if (/财务|审计报告/.test(s) && rule.category !== '评分') {
        const required = unique(standard.match(/(?:19|20)\d\d/g) || [])
        const docs = rows.filter((r) => /财务|审计报告/.test(context(r)))
        const years = unique(
          docs.flatMap((r) => norm(r.text).match(/(?:19|20)\d\d(?=年度|财务|审计|年(?!\d))/g) || [])
        )
        const absent = required.filter((y) => !years.includes(y))
        const missing = unique(s.match(/资产负债表|利润表|现金流量表|审计意见/g) || []).filter(
          (f) => !rows.some((r) => norm(r.text).includes(f))
        )
        emit(
          NEG,
          !years.length || missing.length
            ? MISS
            : !required.length
              ? ASK
              : absent.length
                ? FAIL
                : OK,
          '财务年度要求 ' +
            required.join('、') +
            '，定位 ' +
            (years.join('、') || '无') +
            (missing.length ? '；缺少 ' + missing.join('、') : ''),
          docs
        )
      } else if (/格式|模板|签字|盖章|表格/.test(n) || /签字|盖章|固定模板/.test(standard))
        templateCheck(ctx)
      else if (/一级标题|可见性|章节遗漏|证明材料|逐点响应/.test(n)) visibility(ctx)
      else if (rule.category === '文字' || /文字|残留|针对性|错别字/.test(n)) textCheck(ctx)
      else if (/检测报告|设备核验|设备参数|设备型号|四方|技术参数/.test(n) && /报告|四方/.test(s))
        deviceCheck(ctx)
      else if ((rule.category === '人员' || /证书|人员资格/.test(n)) && !/跨册|一致性/.test(n))
        personCheck(ctx)
      else if (
        /查询|打印|生成日期|生成时间|落款|日期|时间轴/.test(n) ||
        /信誉查询|网页显示/.test(s)
      )
        dateCheck(ctx)
      else if (rule.category === '评分' || /最高分档|评分标准/.test(n)) {
        const rating = source ? assess(source, rows) : null
        if (!rating) visibility(ctx)
        else {
          const content =
            !rating.needsProof &&
            rating.evidence.some(
              (r) =>
                norm(r.text).replace(norm(rating.name), '').replace(/[:。]/g, '').length >= 2 &&
                !denied.test(r.text)
            )
          emit(
            VIS,
            content ? OK : MISS,
            content ? '已定位评分相关文字' : '缺少实质评分依据',
            rating.evidence,
            '评分可见性'
          )
          emit(
            TOP,
            rating.value === null ? (rating.range ? ASK : MISS) : rating.gap > 0 ? FAIL : OK,
            rating.reason + '。' + rating.advice,
            rating.evidence,
            '最高档'
          )
        }
      } else compareFields(ctx)
      if (scopedRows.some((r) => !readable(r) && (r.scan || r.error || r.text)))
        emit(
          VIS,
          MISS,
          '部分页面无法识别，请补录原文',
          scopedRows.filter((r) => !readable(r)),
          '识别异常'
        )
    }
    if (!out.length) emit(NEG, MISS, '未提取到可核对条件')
    // A partial OCR failure cannot close a previously unresolved finding.
    if (out.some((x) => x.key === JSON.stringify([rule.id || rule.name, '识别异常']))) {
      for (const item of out)
        if (item.status === OK) {
          item.status = ASK
          item.reason += '；存在无法识别的页面'
          item.impact = '未完成全范围检查'
          item.advice = '核实原件后重试'
        }
    }
  } catch {
    out.length = 0
    emit(NEG, ERR, '规则执行失败，请复核输入格式')
  }
  return out
}
export function diff(previousItems, currentItems) {
  const index = (items) => new Map(items.map((x) => [x.key, x]))
  const prev = index(previousItems),
    cur = index(currentItems)
  const result = { fixed: [], remain: [], added: [], unknown: [] }
  const unresolved = (x) => x && [FAIL, MISS, ASK].includes(x.status)
  for (const [key, p] of prev) {
    if (!unresolved(p)) continue
    const c = cur.get(key)
    if (!c || !enabled(c.rule || {}) || [ERR, OFF].includes(c.status)) result.unknown.push(key)
    else if (c.status === OK) {
      const changed = ['standard', 'scope', 'fields'].some((k) =>
        k === 'standard'
          ? conditionText(c.rule?.standard || '') !== conditionText(p.rule?.standard || '')
          : norm(c.rule?.[k]) !== norm(p.rule?.[k])
      )
      result[changed ? 'unknown' : 'fixed'].push(key)
    } else if (c.status === FAIL) result.remain.push(key)
    else result.unknown.push(key)
  }
  for (const [key, c] of cur)
    if (unresolved(c) && !unresolved(prev.get(key))) result.added.push(key)
  return result
}
