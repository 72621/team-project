// A role in an exclusion (e.g. “除项目负责人外”) is not the subject of the requirement.
const manager = /项目经理|项目负责人/
const member = /其他人员|其他成员|团队成员|项目组成员|除项目(?:经理|负责人)(?:以)?外/
export function personnelRole(text) {
  if (member.test(text)) return '其他人员'
  return manager.test(text) ? '项目负责人' : '项目人员'
}

// Require a staff qualification or staffing condition, not just a mention of 人员 or 证书.
export function personnelTopic(text) {
  const role = personnelRole(text)
  const staff = role !== '项目人员' || /人员|项目团队|持证人|技术负责人/.test(text)
  if (
    !/职称|执业资格|建造师|[中高初]级工程师|注册安全工程师|信息系统项目管理师/.test(text) &&
    !(
      staff &&
      /资格|证书|持证|社保|社会保险|任职|从业年限|工作经验|学历|配备|不少于|至少|人员数量/.test(
        text
      )
    ) &&
    !/^(?:项目经理|项目负责人)$/.test(text)
  )
    return ''
  return role === '项目负责人' ? '项目经理资格' : '项目人员证书'
}

export function matchesPersonnelRule(name, text) {
  const topic = personnelTopic(text)
  if (!topic) return false
  if (/项目经理/.test(name) && topic !== '项目经理资格') return false
  if (/职称/.test(name)) return /职称|工程师/.test(text)
  if (/数量/.test(name)) return /数量|配备|\d+(?:名|人)/.test(text)
  if (/有效期/.test(name)) return /有效|到期/.test(text)
  return true
}

const compact = (text) => text.normalize('NFKC').replace(/\s+/g, '')
const field =
  /^(?:拟派|拟任|本项目)?(项目负责人|项目经理|技术负责人|项目人员|人员|姓名|持证人|持有人)(?:姓名)?(?:[:=]|为|是)([\p{Script=Han}]{2,4}?)(?=持有|持证|具备|拥有|[,。;|(:]|$)/u
const namedHolder =
  /^(项目负责人|项目经理|技术负责人|项目人员|人员|姓名|持证人|持有人)([\p{Script=Han}]{2,4}?)(?=持有|持证|具备|拥有)/u
const validName = (name) =>
  /^[\p{Script=Han}]{2,4}$/u.test(name) &&
  !/^(?:姓名|待定|待填写|不适用|未提供|无此项|详见.*|负责人|高级工程师|工程师)$/.test(name)
const credential = /证书|持证|资格证|职称|执业证|建造师|工程师|项目管理师|pmp|cisp|itil|ccie/i
const proofTitle =
  /^(?:[\u4e00-\u9fff]{0,12}(?:工程师|建造师|职称证书|资格证书|执业证书)(?:\([^()]{1,25}\))?(?:及社保(?:证明)?)?|社保(?:缴纳)?(?:证明|说明))$/
const roleHeading =
  /^(?:拟派|拟投入的)?(项目负责人|项目经理|其他人员|其他成员|(?:项目服务|项目)?团队成员|项目组成员)(?:证书|证明材料|资质|简历)?[:：]?$/
const label = (text) =>
  text.replace(
    /^(?:第[一二三四五六七八九十\d]+[章节]|\([一二三四五六七八九十\d]+\)|[一二三四五六七八九十\d.]+[.、])/,
    ''
  )

// Preserve the original rows for preview. A title locates evidence but cannot identify a holder.
export function personnelEvidence(rows, target) {
  const people = new Map()
  const certificates = new Map()
  const sections = []
  const headers = []
  let section, table, file
  const accepts = (role) => target === '项目人员' || target === role
  function record(name, role, row, holder = false) {
    if (!validName(name)) return
    if (credential.test(row.text)) {
      if (!certificates.has(name)) certificates.set(name, [])
      certificates.get(name).push(row)
    }
    if (!accepts(role) || (holder && target !== '项目人员')) return
    if (!people.has(name)) people.set(name, [])
    people.get(name).push(row)
  }
  for (const row of rows) {
    const doc = row.docId || row.file
    if (file !== doc) {
      file = doc
      section = table = null
    }
    const text = label(compact(row.text))
    const heading = text.match(roleHeading)
    if (heading) {
      section = { role: personnelRole(heading[1]), rows: [row] }
      sections.push(section)
      table = null
      continue
    }
    if (section && proofTitle.test(text)) {
      section.rows.push(row)
      continue
    }

    // DOCX/XLSX rows retain their column separators. Bind names only under a roster header.
    const group = row.loc?.split(' · 第 ')[0]
    if (table && (table.group !== group || !text.includes('|'))) table = null
    if (text.includes('|')) {
      const cells = text.split('|')
      const column = cells.findIndex((c) => /^(?:人员)?姓名$/.test(c))
      if (column >= 0 && /职称|证书|资格|岗位|职务|任职/.test(text)) {
        table = { group, column }
        headers.push(row)
        continue
      }
      if (table) {
        const role = manager.test(text) ? '项目负责人' : section?.role || '其他人员'
        record(cells[table.column], role, row)
        continue
      }
      if (/^(?:项目经理|项目负责人|技术负责人|持证人)$/.test(cells[0])) {
        record(cells[1], personnelRole(cells[0]), row, cells[0] === '持证人')
        continue
      }
    }

    const match = text.match(field) || text.match(namedHolder)
    if (match) {
      const [, key, name] = match
      const role =
        manager.test(key) || /(?:岗位|职务|任职)[:=|](?:项目经理|项目负责人)/.test(text)
          ? '项目负责人'
          : section?.role || (key === '姓名' ? '项目人员' : '其他人员')
      if (
        key !== '姓名' ||
        section ||
        role === '项目负责人' ||
        row.kind === '人员证明' ||
        credential.test(text)
      )
        record(name, role, row, /^持/.test(key))
      continue
    }
    section = null
  }
  const anchors = sections.filter((s) => accepts(s.role)).flatMap((s) => s.rows)
  const evidence = [
    ...new Set([
      ...anchors,
      ...[...people].flatMap(([name, refs]) => [...refs, ...(certificates.get(name) || [])]),
      ...headers,
    ]),
  ]
  return { people, certificates, evidence }
}
