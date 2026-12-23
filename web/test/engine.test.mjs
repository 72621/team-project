import { test } from 'node:test'
import assert from 'node:assert/strict'
import { select, check, diff } from '../audit/engine.js'
import { score, total } from '../audit/score.js'
const row = (text, kind = '技术文件', chapter = '', loc = '段落1') => ({
  file: kind + '.docx',
  kind,
  chapter,
  loc,
  page: null,
  text,
})
const tender = (text) => row(text, '招标文件')
function rule(name, standard = '', props = {}) {
  return {
    id: name,
    name,
    standard,
    fields: '',
    category: '商务',
    priority: '重点',
    scope: '全部',
    origin: '招标',
    source: standard ? tender(standard) : null,
    enabled: true,
    reference: '',
    note: '',
    ...props,
  }
}
const business = (text) => row(text, '商务文件')
const staff = (text) => row(text, '人员证明')
const paper = (text) => row(text, '设备证明', '检测报告')
const year = rule('财务报告年度', '要求提供2024年度财务报告', { category: '资格' })
const credit = rule('信誉查询日期', '查询日期不得早于2025年3月1日')
const candidate = rule('项目经理证书', '项目经理须持有有效的一级建造师证书', { category: '人员' })
const cutoff = tender('投标截止时间：2025-06-30')
const roster = staff('项目经理：李明')
const cert = staff('持证人：李明，一级建造师证书，有效期至2026-05-01')
const device = rule('设备检测报告', '带宽不得低于1Gbps，须提供检测报告', { category: '技术' })
const offer = row('交换机 型号：SW-8，带宽1Gbps')
const proof = paper('交换机 型号：SW-8，带宽1000Mbps')
const title = tender('项目名称：云河网络建设项目')
const heading = rule('一级标题检查', '必须有一级标题', { fields: '项目实施方案', category: '评分' })
const quality = rule('质量保证方案项目残留', '质量保证措施须针对本项目', { category: '文字' })
const warranty = rule('质保期', '质保期不少于3年')
const cross = rule('质保期跨册一致性', '同一服务范围须一致', { scope: '商务册,技术册' })
const response = rule('响应时间', '故障响应不得超过30分钟')
const scenarios = [
  ['质保承诺', warranty, [row('质保期2年')], [row('保修期限36个月')]],
  [
    '商务与技术册',
    cross,
    [business('质保期3年'), row('质保期5年')],
    [business('质保期3年'), row('质保期36个月')],
  ],
  ['响应时限', response, [row('响应时间2小时')], [row('响应时间0.5小时')]],
  ['财务年度', year, [business('2023年度财务报告')], [business('2024年度财务报告')]],
  ['信誉查询', credit, [row('查询时间2025-02-28')], [row('查询时间2025-03-01')]],
  [
    '查询与打印',
    rule('网页查询日期与PDF打印日期', '查询及打印不早于2025-01-01'),
    [row('网页查询日期2025-02-01，PDF打印日期2025-02-02')],
    [row('查询日期2025-02-01，打印日期2025-02-01')],
    [],
    '待人工确认',
  ],
  [
    '人证对应',
    candidate,
    [roster, staff('持证人：王鹏，一级建造师证书，有效期至2026-01-01')],
    [roster, cert],
    [cutoff],
    '证据不足',
  ],
  [
    '证书过期',
    candidate,
    [roster, staff('持证人：李明，一级建造师证书，有效期至2025年2月28日')],
    [roster, cert],
    [cutoff],
  ],
  ['报告型号', device, [offer, paper('交换机型号SW-9，带宽1Gbps')], [offer, proof]],
  ['检测参数', device, [offer, paper('交换机型号SW-8，带宽500Mbps')], [offer, proof]],
  [
    '一级标题',
    heading,
    [row('技术方案详见附件')],
    [row('组织现场勘测与分区割接', '技术文件', '第一章 项目实施方案')],
  ],
  [
    '其他项目残留',
    quality,
    [row('质量保证方案，项目名称：山川园区建设项目')],
    [row('质量保证方案，项目名称：云河网络建设项目')],
    [title],
  ],
  [
    '固定模板',
    rule('固定模板', '投标函必须包含三个字段', { fields: '投标人,金额,日期' }),
    [business('投标函 投标人：甲，金额：100')],
    [business('投标函 投标人：甲，金额：100，日期：2026-01-02')],
  ],
]
for (const [i, [name, r, bad, good, refs = [], status = '不符合要求']] of scenarios.entries()) {
  test(i + 1 + ' ' + name + ' / 异常', () => {
    const result = check(r, bad, refs)
    assert.ok(
      result.some((x) => x.status === status),
      JSON.stringify(result)
    )
    for (const item of result) {
      assert.ok(item.reason && item.advice && item.key && item.impact)
      assert.ok(item.evidence.every((x) => x.page === null && x.file && x.loc && x.text))
    }
  })
  test(i + 1 + ' ' + name + ' / 满足条件', () => {
    const result = check(r, good, refs)
    assert.ok(result.length && result.every((x) => x.status === '符合要求'), JSON.stringify(result))
  })
  test(i + 1 + ' ' + name + ' / 缺证', () => {
    const result = check(r, [], refs)
    assert.ok(
      result.length && result.every((x) => ['待人工确认', '证据不足'].includes(x.status)),
      JSON.stringify(result)
    )
  })
}
test('14 自定义重点、专项、范围、停用与否决权限', () => {
  const custom = {
    ...warranty,
    id: 'c',
    origin: '自定义',
    scope: '商务册',
    standard: '质保期不少于3年，否则废标',
  }
  const rules = [custom, year, { ...candidate, enabled: false }, { ...credit, priority: '不适用' }]
  assert.deepEqual(select(rules, { mode: '全量' }), [custom, year])
  assert.deepEqual(select(rules, { mode: '专项', category: '资格' }), [year])
  assert.deepEqual(select(rules, { mode: '自定义' }), [custom])
  const [issue] = check(custom, [business('质保期2年'), row('质保期4年')])
  assert.equal(issue.category, '负偏离')
  assert.equal(issue.status, '不符合要求')
  assert.ok(!issue.evidence.some((x) => x.kind === '技术文件'))
})
test('15 复核分开标记已改、遗留、新增和无法判定', () => {
  const original = check(warranty, [row('质保期2年')])
  const fixed = check(warranty, [business('质保期3年')])
  const newIssues = check(response, [row('故障响应2小时')])
  assert.deepEqual(diff(original, [...fixed, ...newIssues]), {
    fixed: [original[0].key],
    remain: [],
    added: [newIssues[0].key],
    unknown: [],
  })
  assert.deepEqual(diff(original, original).remain, [original[0].key])
  for (const now of [
    [],
    check(warranty, []),
    check({ ...warranty, enabled: false }, []),
    check(warranty, null),
  ]) {
    assert.deepEqual(diff(original, now).unknown, [original[0].key])
  }
})
test('16 未识别页面不能视作通过', () => {
  for (const text of ['', 'OCR失败', '无法识别']) {
    const items = check(warranty, [{ ...row(text), scan: true }])
    assert.ok(items.every((i) => i.status === '证据不足'))
  }
})
test('断点恢复与重复执行结果一致，输入不变，跨 200 行仍可定位', () => {
  const rows = Array.from({ length: 450 }, (_, i) => row('普通段落' + i))
  rows.push(row('质保期2年', '技术文件', '售后服务', '段落451'))
  const before = structuredClone(rows)
  const rules = [warranty, year, response]
  const one = rules.flatMap((r) => check(r, rows))
  const resumed = JSON.parse(JSON.stringify(check(warranty, rows))).concat(
    rules.slice(1).flatMap((r) => check(r, rows))
  )
  assert.deepEqual(one, resumed)
  assert.deepEqual(
    one,
    rules.flatMap((r) => check(r, rows))
  )
  assert.equal(one[0].evidence.at(-1).loc, '段落451')
  assert.deepEqual(rows, before)
})
test('同一设备下的多指标按量纲逐项核对', () => {
  const r = rule('设备检测报告', '带宽至少1Gbps，功耗不高于40W，须提供检测报告')
  const items = check(r, [row('型号A1，带宽1Gbps，功耗30W'), paper('型号A1，带宽1Gbps，功耗50W')])
  assert.deepEqual(
    items.map((x) => x.status),
    ['符合要求', '符合要求', '不符合要求']
  )
})
test('服务范围不同不判跨册冲突，缺一册不能通过', () => {
  const res = check(cross, [business('硬件质保3年'), row('软件质保5年')])
  assert.equal(res.length, 2)
  assert.ok(res.every((x) => x.status === '证据不足'))
  assert.notEqual(res[0].key, res[1].key)
})
test('废标必须有否决原文，单纯星标或必查不够', () => {
  for (const [text, type] of [
    ['★ 质保期不少于3年', '负偏离'],
    ['质保期不少于3年，否则投标无效', '废标项'],
  ]) {
    const [x] = check(rule('质保期', text, { priority: '必查' }), [row('质保期2年')])
    assert.equal(x.category, type)
  }
})
test('日期按动态截止日，打印或元数据不替代查询时间', () => {
  assert.equal(
    check(credit, [row('元数据时间2025-09-01，打印日期2025-05-01')])[0].status,
    '证据不足'
  )
  const r = rule('查询日期', '投标截止前30天内查询')
  assert.equal(check(r, [row('查询日期2025-06-01')], [cutoff])[0].status, '符合要求')
  assert.equal(
    check(r, [row('查询日期2025-06-01')], [tender('投标截止2025-08-30')])[0].status,
    '不符合要求'
  )
})
test('上下限、区间和正偏离', () => {
  for (const [req, bid, status] of [
    ['带宽1至2Gbps', '带宽500Mbps', '不符合要求'],
    ['带宽1至2Gbps', '带宽1.5Gbps', '符合要求'],
    ['带宽高于1Gbps', '带宽1Gbps', '不符合要求'],
    ['带宽不低于1Gbps', '带宽2Gbps', '符合要求'],
  ]) {
    assert.equal(check(rule('带宽', req), [row(bid)])[0].status, status)
  }
  assert.match(check(warranty, [row('质保4年')])[0].reason, /正偏离/)
})
test('评分依原文，主观、报价和缺失证据不编造分数', () => {
  const criteria = [
    tender('业绩：每提供1个案例得2分，最高6分'),
    tender('实施方案：根据针对性主观评价0至8分'),
    tender('报价：按评标基准价计算，满分30分'),
    tender('故障响应30分钟内'),
  ]
  const bids = [row('同类业绩2个案例'), row('实施方案考虑现场条件')]
  const scores = score(criteria, bids)
  assert.equal(scores.length, 3)
  assert.deepEqual(
    scores.map((x) => x.value),
    [4, null, null]
  )
  assert.equal(scores[0].gap, 2)
  assert.equal(scores[0].source, criteria[0])
  assert.equal(scores[0].evidence[0], bids[0])
  assert.match(scores[1].range, /0.*8/)
  assert.match(scores[2].reason, /报价/)
  assert.equal(total(scores), 4)
  assert.equal(total([scores[0], { ...scores[1], manual: 6 }]), 10)
  assert.equal(total(score(criteria, [])), null)
  assert.equal(total([{ max: 5, value: 0 }]), 0)
})
test('分档计分、封顶及可见性', () => {
  const source = tender('培训：提供2场得3分，提供4场得6分，满分6分')
  const [x] = score([source], [row('培训2场')])
  assert.equal(x.value, 3)
  const r = rule('培训评分标准', source.text, { category: '评分' })
  assert.deepEqual(
    check(r, [row('培训2场')]).map((x) => x.category),
    ['评分点可见性', '最高分档']
  )
  assert.equal(score([tender('业绩：每项得2分，最高5分')], [row('业绩8项')])[0].value, 5)
})
test('模板固定文字、签章和空白占位', () => {
  const r = rule('固定格式', '固定文字：承诺履行合同。', { fields: '投标人' })
  assert.equal(check(r, [business('投标函，投标人：甲，承诺履行合同。')])[0].status, '符合要求')
  assert.equal(check(r, [business('投标函，投标人：甲。')])[0].status, '不符合要求')
  assert.equal(
    check(rule('盖章核验', '须盖章'), [business('投标函，盖章处')])[0].status,
    '待人工确认'
  )
  assert.equal(check(rule('文字质量'), [row('待填写，签约日期2025-02-30')])[0].status, '不符合要求')
})
test('评分对象隔离，中文数量和明确零分', () => {
  const rows = [row('案例2个，业绩1项，响应时间40分钟，人员6名')]
  const criteria = [
    '案例：每提供一个案例得2分，最高6分',
    '业绩：不少于3项得5分，不少于1项得2分',
    '响应时间：30分钟以内得3分，超过30分钟得0分',
  ].map(tender)
  assert.deepEqual(
    score(criteria, rows).map((x) => x.value),
    [4, 2, 0]
  )
})
test('主观区间、缺少封顶、欠缺证明，不能冒充确定分', () => {
  const criteria = [
    '售后服务方案：优5分，良3分，一般1分',
    '业绩：每项得2分',
    '业绩：每项得2分，须附合同，满分8分',
  ].map(tender)
  const res = score(criteria, [row('业绩2项，售后服务方案含巡检值班')])
  assert.match(res[0].range, /0.*5/)
  assert.equal(res[1].max, null)
  assert.match(res[2].reason, /佐证/)
  assert.equal(total(res), null)
})
test('证据晚于截止、澄清冲突和生成日期隔离', () => {
  const r = rule('查询时间', '投标截止前10天内查询')
  const bid = [row('查询时间2025年6月25日，报告生成时间2025年7月1日')]
  assert.equal(check(r, bid, [cutoff])[0].status, '符合要求')
  assert.equal(check(r, bid, [cutoff, tender('投标截止2025-06-20')])[0].status, '待人工确认')
  assert.equal(
    check(rule('报告生成时间', '生成日期不得晚于2025-06-30'), bid)[0].status,
    '不符合要求'
  )
})
test('扫描失败与部分正常证据共存时不能自动关闭', () => {
  const prev = check(warranty, [row('质保1年')])
  const now = check(warranty, [row('质保3年'), { ...row('扫描件'), scan: true }])
  assert.equal(diff(prev, now).fixed.length, 0)
  assert.ok(now.every((x) => x.status !== '符合要求'))
})
test('设备型号修订后同一对象仍可追踪', () => {
  const bad = check(device, [offer, paper('交换机型号SW-9，带宽1Gbps')])
  const good = check(device, [offer, proof])
  assert.deepEqual(diff(bad, good).fixed, [bad[0].key])
})
test('自定义规则不得降低招标门槛', () => {
  const r = rule('质保期', '质保期至少1年', { origin: '自定义', source: null })
  assert.equal(check(r, [row('质保期2年')], [warranty.source])[0].status, '待人工确认')
})
test('文字异常、空白与重复段落', () => {
  const r = rule('文字质量')
  for (const text of [
    '请删除填写说明',
    '商务表格|甲||两年',
    '合同日期2025-02-30',
    '此处保正按期履约',
    'XXX项目',
  ]) {
    assert.equal(check(r, [row(text)])[0].status, '不符合要求')
  }
  const paragraph = row('施工计划需要遵循现场协调和测试验收要求。')
  assert.equal(check(r, [paragraph, { ...paragraph, loc: '段落2' }])[0].status, '不符合要求')
})
test('中断和坏输入应保留检查失败状态', () => {
  assert.equal(check(response, null)[0].status, '检查失败')
  assert.equal(check({ ...response, enabled: false }, [])[0].status, '不适用')
})
test('每个启用规则都有结果，证据包含原文位置', () => {
  for (const [, r, bad, , refs] of scenarios) {
    const rows = check(r, bad, refs)
    assert.ok(rows.length)
    assert.ok(rows.every((x) => x.evidence.includes(r.source)))
  }
})
test('解析模块用主题填充 fields 时仍读取原始字段、标题和证明', () => {
  const rules = [
    rule('固定格式及模板', '固定模板必须包含：姓名、电话', { fields: '固定格式及模板' }),
    rule('章节及一级标题', '必须含一级标题：实施方案', { fields: '章节及一级标题' }),
    rule('必备证明材料', '应提供检测报告', { fields: '必备证明材料' }),
  ]
  const rows = [
    business('投标函 姓名：甲，电话：123456'),
    row('安排试运行验收', '技术文件', '第一章 实施方案'),
    paper('检测报告 型号：A100'),
  ]
  for (const r of rules) assert.equal(check(r, rows)[0].status, '符合要求')
})
test('内置规则绑定招标依据并保留原规则 ID', () => {
  const r = rule('财务报告年度及完整性', '财务报告年度及完整性', {
    fields: '财务报告年度及完整性',
    origin: '内置',
    source: null,
  })
  const source = tender('提供2024年度财务报告和资产负债表')
  const [item] = check(r, [business('2024年度财务报告')], [source])
  assert.equal(item.status, '证据不足')
  assert.equal(item.rule.id, r.id)
  assert.ok(item.evidence.includes(source))
})
test('规则放宽不能伪装成整改', () => {
  const rows = [business('质保2年')]
  const old = check(warranty, rows)
  const changed = check({ ...warranty, standard: '质保至少1年' }, rows)
  assert.deepEqual(diff(old, changed).unknown, [old[0].key])
})
test('分册冲突按设备隔离，重复规则重跑不增项', () => {
  const rows = [
    business('交换机质保3年'),
    row('交换机质保36个月'),
    row('路由器质保2年'),
    business('路由器质保1年'),
  ]
  const items = check(cross, rows)
  assert.deepEqual(
    items.map((x) => x.status),
    ['符合要求', '不符合要求']
  )
  assert.equal(diff(items, [...items, ...items]).remain.length, 1)
})
test('合同日期、有效期与文件元数据保持隔离', () => {
  const r = rule('合同日期', '合同日期不早于2024年10月1日')
  assert.equal(check(r, [row('合同日期2024-01-02，元数据时间2025-01-02')])[0].status, '不符合要求')
  assert.equal(check(r, [row('元数据时间2025-01-02')])[0].status, '证据不足')
})
