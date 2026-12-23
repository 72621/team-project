import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'

// Fill standalone paragraphs only. Keep the first run's formatting and the surrounding package.
export function fillTemplate(
  bytes,
  name,
  doc,
  parser = new DOMParser(),
  serializer = new XMLSerializer()
) {
  const path = 'word/document.xml'
  let total = 0
  const files = unzipSync(bytes, {
    filter: (f) => {
      total += f.originalSize
      if (total > 50 * 1024 * 1024) throw Error('模板解压后超过 50 MB')
      return true
    },
  })
  if (!files[path] || files['word/vbaProject.bin']) throw Error('请选择无宏且未加密的 DOCX 文件')
  const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const xml = parser.parseFromString(strFromU8(files[path]), 'application/xml')
  if (xml.getElementsByTagName('parsererror').length) throw Error('模板正文 XML 无效')
  const blocks = doc.parts.slice(0, doc.start)
  const answers = doc.parts
    .slice(doc.start)
    .map((r) => [r.title, r.context, '拟应答　' + r.text].join('\n'))
    .join('\n\n')
  const fields = new Map(blocks.map((r) => [r.title, r.text]))
  fields.set('项目名称', name)
  fields.set('方案正文', blocks.map((r) => r.title + '\n' + r.text).join('\n\n'))
  fields.set('逐条应答', answers)
  const used = new Set()
  for (const p of Array.from(xml.getElementsByTagNameNS(ns, 'p'))) {
    const runs = Array.from(p.getElementsByTagNameNS(ns, 't'))
    const raw = runs
      .map((t) => t.textContent)
      .join('')
      .trim()
    const key = raw.match(/^\{\{([^{}]+)\}\}$/)?.[1]
    if (!key) continue
    if (!fields.has(key)) throw Error('未识别的模板字段：' + key)
    const [first, ...rest] = runs
    for (const t of rest) t.textContent = ''
    const lines = fields
      .get(key)
      .replace(/[\x00-\x08\x0b-\x1f]/g, '')
      .split('\n')
    let last = first
    first.textContent = lines.shift()
    for (const line of lines) {
      const br = xml.createElementNS(ns, 'w:br')
      const text = first.cloneNode(false)
      text.textContent = line
      last.parentNode.insertBefore(br, last.nextSibling)
      br.parentNode.insertBefore(text, br.nextSibling)
      last = text
    }
    used.add(key)
  }
  if (!used.has('逐条应答') || (!used.has('方案正文') && blocks.some((r) => !used.has(r.title))))
    throw Error('缺少独立一段的 {{逐条应答}}、{{方案正文}} 或对应章节标题')
  files[path] = strToU8(serializer.serializeToString(xml))
  return zipSync(files)
}
