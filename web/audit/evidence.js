// Project only the bidder's answer from comparison tables. Keep the unmodified
// source row for original-document preview, editing and export.
export function offerRows(rows) {
  const result = []
  let table, layout
  for (const row of rows) {
    if (row.indexOnly) continue
    const group = row.table || row.loc?.match(/^(.+) · 第 \d+ 行$/)?.[1]
    if (!group || table !== group) {
      table = group
      layout = null
    }
    if (!group || (!row.cells && !row.text.includes('|'))) {
      result.push(row)
      continue
    }
    const cells = row.cells || row.text.split('|').map((c) => c.trim())
    const labels = cells.map((c) => c.replace(/\s/g, ''))
    const request = labels.findIndex((x) =>
      /^(?:招标|采购|招标文件)(?:规格|要求|参数|技术参数|条款)$/.test(x)
    )
    const answer = labels.findIndex((x) =>
      /^(?:投标|响应|投标文件|供应商)(?:规格|参数|响应|应答|技术参数|情况|内容)$/.test(x)
    )
    if (labels.some((x) => /^(?:投标索引表|投标文件章节位置|应答索引表)$/.test(x))) {
      layout = { index: true }
      continue
    }
    if (request >= 0 && answer >= 0) {
      layout = { request, answer, width: cells.length }
      continue
    }
    if (layout?.index) continue
    if (!layout) {
      result.push(row)
      continue
    }
    // Split/merged item-name columns can move both specification columns.
    const shift = cells.length - layout.width
    if (shift < 0) continue
    const value = cells[layout.answer + shift]?.trim()
    if (!value || /^[-/—]+$/.test(value)) continue
    const subject = cells.slice(0, layout.request + shift).filter((s) => s && !/^[\d.]+$/.test(s))
    const title = subject.join(' / ')
    result.push({
      ...row,
      text: title ? title + '：' + value : value,
      cells: [title, value],
      headers: ['条目', '投标应答'],
      response: true,
      originals: [row],
    })
  }
  return result
}

export function sameRow(a, b) {
  return (
    !!a &&
    !!b &&
    (a.rowId && b.rowId
      ? a.rowId === b.rowId && a.docId === b.docId
      : a.loc === b.loc && a.text === (b.originals?.[0]?.text || b.text))
  )
}
