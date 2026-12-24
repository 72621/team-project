import { unzipSync, strFromU8 } from 'fflate'

const nodes = (el, name) => Array.from(el.getElementsByTagNameNS('*', name))
const content = (el) =>
  nodes(el, 't')
    .map((t) => t.textContent)
    .join('')
    .trim()

// Keep each table row together so labels and values remain associated.
export async function office(bytes, ext, add, warn, progress) {
  let size = 0
  const parts = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      const wanted =
        ext === 'docx'
          ? name === 'word/document.xml' || name === 'word/styles.xml'
          : /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(
              name
            )
      if (wanted && (size += originalSize) > 160 * 1024 * 1024)
        throw Error('文档解压后过大，请按章节拆分')
      return wanted
    },
  })
  function xml(path) {
    if (!parts[path]) throw Error('缺少文档内容 ' + path)
    const doc = new DOMParser().parseFromString(strFromU8(parts[path]), 'application/xml')
    if (nodes(doc, 'parsererror').length) throw Error('无法解析 ' + path)
    return doc
  }
  async function batch(list, fn, index = 0, total = 1) {
    for (let i = 0; i < list.length; i++) {
      fn(list[i], i)
      if ((i + 1) % 100 === 0 || i === list.length - 1) {
        progress((index + (i + 1) / list.length) / total)
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
  }
  if (ext === 'docx') {
    const doc = xml('word/document.xml')
    // Word frequently saves “Heading 1” as an opaque ID such as "2".
    const levels = new Map()
    const contents = new Set()
    const styles = 'word/styles.xml'
    if (parts[styles]) {
      for (const style of nodes(xml(styles), 'style')) {
        const name = nodes(style, 'name')[0]?.getAttribute('w:val') || ''
        if (/^(?:toc|目录)\s*\d+$/i.test(name)) contents.add(style.getAttribute('w:styleId'))
        const outline = nodes(style, 'outlineLvl')[0]?.getAttribute('w:val')
        const level =
          outline != null
            ? Number(outline) + 1
            : Number(name.match(/^(?:Heading|标题)\s*(\d+)$/i)?.[1])
        if (level >= 1 && level <= 9) levels.set(style.getAttribute('w:styleId'), level)
      }
    }
    const path = []
    const tables = new Map(nodes(doc, 'tbl').map((table, i) => [table, i + 1]))
    const counts = new Map()
    await batch(nodes(doc, 'p'), (p, i) => {
      let tr = p.parentNode
      while (tr && tr.localName !== 'tr') tr = tr.parentNode
      let loc = '段落 ' + (i + 1),
        text = content(p),
        container = p,
        cells
      if (tr) {
        if (tr.firstParagraphProcessed) return
        tr.firstParagraphProcessed = true
        container = tr
        const table = tables.get(tr.parentNode)
        const row = (counts.get(table) || 0) + 1
        counts.set(table, row)
        loc = '表 ' + table + ' · 第 ' + row + ' 行'
        cells = nodes(tr, 'tc').map((cell) => nodes(cell, 'p').map(content).join(' '))
        text = cells.join(' | ')
      }
      let reason = ''
      if (nodes(container, 'drawing').length || nodes(container, 'pict').length)
        warn((reason = loc + ' 含嵌入图片，请另传图片进行识别'))
      const style = nodes(p, 'pStyle')[0]?.getAttribute('w:val')
      const level =
        !tr && (levels.get(style) || Number(style?.match(/^(?:Heading|标题)\s*(\d)$/i)?.[1]))
      if (level && text) {
        path.length = level - 1
        path.push(text)
      }
      add(text, loc, {
        unitKind: tr ? 'tableRow' : 'paragraph',
        reason,
        ...(tr ? { cells, blockType: 'table' } : level ? { headingLevel: level } : {}),
        ...(contents.has(style) ? { indexOnly: true } : {}),
        heading: !!level,
        chapter: path.length ? path.filter(Boolean).join(' / ') : undefined,
      })
    })
    return
  }
  const strings = parts['xl/sharedStrings.xml']
    ? nodes(xml('xl/sharedStrings.xml'), 'si').map(content)
    : []
  const rels = new Map(
    nodes(xml('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [
      r.getAttribute('Id'),
      r.getAttribute('Target'),
    ])
  )
  const sheets = nodes(xml('xl/workbook.xml'), 'sheet')
  for (const [index, sheet] of sheets.entries()) {
    const name = sheet.getAttribute('name')
    const target = rels.get(sheet.getAttribute('r:id'))
    try {
      const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target
      const rows = nodes(xml(path), 'row')
      await batch(
        rows,
        (row, i) => {
          const loc = name + ' · 第 ' + (row.getAttribute('r') || i + 1) + ' 行'
          let reason = ''
          const cells = nodes(row, 'c').map((c) => {
            const type = c.getAttribute('t'),
              value = nodes(c, 'v')[0]?.textContent
            if (value === undefined && nodes(c, 'f').length)
              warn((reason = loc + ' 公式缺少缓存值，请核实'))
            return type === 's' ? strings[value] : type === 'inlineStr' ? content(c) : value
          })
          add(cells.join(' | '), loc, {
            chapter: name,
            unitKind: 'sheetRow',
            reason,
            cells,
            refs: nodes(row, 'c').map((c) => c.getAttribute('r')),
          })
        },
        index,
        sheets.length
      )
    } catch (e) {
      const reason = name + ' 解析失败：' + e.message
      warn(reason)
      add('', name, { unitKind: 'sheetRow', reason, unknownTotal: true })
    }
  }
}
