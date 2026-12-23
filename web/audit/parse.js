export const categories = ['资格', '商务', '评分', '人员', '技术', '文字']
export const priorities = ['必查', '重点', '常规', '不适用']
const topics = [
  ['项目基本信息', '商务', /项目名称|项目编号|招标人|采购人/],
  ['公告发布日期', '商务', /公告.*(日期|发布|时间)|发布.*公告/],
  ['招标文件获取时间', '商务', /(获取|领取|发售|下载|购买).*文件|文件.*(获取|发售|领取|下载)/],
  ['投标截止及开标时间', '商务', /投标截止|递交.*截止|开标时间|开标日期/],
  ['资格审查办法', '资格', /资格审查|资格要求|投标人资格|资格条件|营业执照|企业资质/],
  ['废标及否决', '资格', /废标|否决|无效投标|投标无效|实质性|★/],
  ['财务报告', '资格', /财务|审计报告|资产负债表/],
  ['企业信誉查询', '资格', /信誉|信用|失信|查询时间|打印日期|报告生成时间/],
  ['商务要求', '商务', /商务|工期|付款|报价|合同|服务期限|交付|履约/],
  ['技术参数及设备', '技术', /设备|技术|参数|型号|带宽|吞吐量/],
  ['项目经理资格', '人员', /项目经理|项目负责人/],
  ['项目人员证书', '人员', /人员|职称|社保|工程师|执业资格/],
  ['设备检测报告', '技术', /检测报告|检验报告|测试报告/],
  ['固定格式及模板', '资格', /格式|模板|范本|样式/],
  ['评标办法与评分表', '评分', /评标|评分|满分|得分|加分|最高档|\d+分(?!钟)/],
  ['质量保证及售后', '商务', /质保|保修|质量保证|售后|维护期|响应时间/],
  ['必备证明材料', '资格', /(须|应|必须|务必|需).*(提供|提交|附|出具)|证明材料/],
  [
    '章节及一级标题',
    '评分',
    /一级标题|章节|目录|^第[一二三四五六七八九十百\d]+[章节篇]|^[一二三四五六七八九十]+、/,
  ],
]
const defaults = [
  '固定格式及模板检查 资格审查办法 企业资格及资质 财务报告年度及完整性 企业信誉证明 信誉查询时间 网页显示日期 PDF打印日期 查询报告生成日期',
  '商务要求符合性 商务要求跨章节一致性 项目工期一致性 质保期一致性 服务期限一致性 付款条件一致性 投标文件时间一致性',
  '原始评标办法提取 按照评分表逐项评分 评分点遗漏检查 最高分档对标 招标内容逐点响应 一级标题对应检查 证明材料可见性',
  '项目经理资格证书 项目经理职称 项目人员证书 人员数量及专业 证书有效期 人员与证书对应关系',
  '设备品牌及型号 设备数量 技术参数符合性 检测报告完整性 检测报告型号一致性 检测报告参数一致性 技术应答一致性 质量保证措施 本项目针对性检查',
  '文字质量及占位符检查',
]
function rule(name, category, origin) {
  return {
    id: crypto.randomUUID(),
    name,
    category,
    origin,
    priority: '重点',
    scope: '全部',
    standard: name,
    reference: '本项目招标文件及已确认澄清文件',
    note: '',
    fields: name,
    enabled: false,
    source: null,
    version: 1,
  }
}
export function builtins() {
  return defaults.flatMap((group, i) =>
    group
      .split(' ')
      .map((name) => ({
        ...rule(name, categories[i], '内置'),
        id: 'builtin-' + name,
        enabled: true,
        priority: i === 0 ? '必查' : '重点',
      }))
  )
}
export const presets = [
  ['政企投标通用质检模板', categories],
  ['设备采购项目模板', ['资格', '商务', '技术', '评分']],
  ['网络建设项目模板', ['技术', '商务', '人员', '评分']],
  ['软件开发项目模板', ['人员', '技术', '评分', '文字']],
  ['运维服务项目模板', ['商务', '人员', '技术']],
  ['资格及废标专项模板', ['资格']],
  ['人员证书专项模板', ['人员']],
  ['技术参数及检测报告专项模板', ['技术']],
].map(([name, groups]) => ({ name, rules: builtins().filter((r) => groups.includes(r.category)) }))

const normalize = (s) =>
  s
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/[。；;]+$/, '')
const clarification = (r) => /澄清|补遗|更正|变更公告/.test(normalize(r.file + r.chapter + r.text))
export function extract(rows) {
  const unique = new Map()
  for (const row of rows) {
    const text = normalize(row.text)
    for (const [name, category, pattern] of topics) {
      if (!pattern.test(text)) continue
      const id = 'tender-' + name + '-' + text
      if (unique.has(id)) {
        unique.get(id).sources.push(row)
        continue
      }
      unique.set(id, {
        ...rule(name, category, '招标'),
        id,
        source: row,
        sources: [row],
        reference: row.file + ' · ' + row.loc,
        standard: row.text,
        fields: name,
        priority:
          /资格|必备|废标|财务/.test(name) || /★|必须|不得/.test(row.text) ? '必查' : '重点',
        enabled: true,
      })
    }
  }
  const result = [...unique.values()]
  const amended = new Set(result.filter((r) => r.sources.some(clarification)).map((r) => r.name))
  const counts = new Map()
  for (const r of result) counts.set(r.name, (counts.get(r.name) || 0) + 1)
  for (const r of result) {
    if (amended.has(r.name) && counts.get(r.name) > 1) {
      r.enabled = false
      r.conflict = '同类条款有澄清或补遗，请对照原文并确认适用依据'
    }
  }
  return result
}
export function custom(text) {
  text = text.trim()
  if (!text) throw Error('请输入检查要求')
  const fields = [],
    scope = []
  for (const match of text.matchAll(
    /商务册|技术册|资格册|售后服务方案|信用中国网页|检测报告|商务文件|技术文件|人员证明|设备证明|投标文件|资格文件/g
  ))
    scope.push(match[0])
  const topic = topics.find(([, , re]) => re.test(text))
  let name = text.slice(0, 36),
    category = topic?.[1] || '文字'
  if (/质保期|保修期|免费维护期/.test(text)) {
    name = '质保期跨文件一致性检查'
    category = '商务'
    fields.push('质保期', '保修期限', '免费维护期限')
  } else if (/信誉|信用|查询时间|打印时间|报告生成/.test(text)) {
    category = '资格'
    name = '信誉证明日期核验'
    fields.push('查询时间', 'PDF打印时间', '报告生成时间')
  } else if (/型号|检测报告/.test(text)) {
    category = '技术'
    name = '设备与检测报告核验'
    fields.push('设备型号', '检测报告型号', '技术参数')
  } else if (/质量保证方案|项目残留/.test(text)) {
    category = '技术'
    name = '质量保证方案针对性'
    fields.push('项目名称', '质量保证方案')
  }
  const draft = rule(name, category, '自定义')
  return {
    ...draft,
    fields: fields.join(',') || topic?.[0] || name,
    scope: [...new Set(scope)].join(',') || '全部',
    standard: text,
    note: '',
    priority: /必须|必查/.test(text) ? '必查' : '重点',
  }
}
