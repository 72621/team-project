import { offerRows } from './evidence.js'

// A staff scoring cell may wrap around a score column and a page number. Only cross a
// page at a split counting phrase, in the same column, retaining every source location.
function personnelLines(rows) {
  const result = []
  let index = -1
  for (const row of rows) {
    const prev = result[index]
    if (
      prev &&
      row.page &&
      /\.pdf$/i.test(row.file) &&
      prev.file === row.file &&
      prev.docId === row.docId &&
      /项目经理|项目负责人|人员证书|同一人.*证书/.test(prev.text)
    ) {
      const last = prev.originals?.at(-1) || prev
      const left = prev.text.normalize('NFKC').replace(/\s/g, '')
      const right = row.text.normalize('NFKC').replace(/\s/g, '')
      const count = /每提供一[个名]$/.test(left)
      if (count && /^(?:\d+分|-\d+-|第\d+页)$/.test(right)) {
        result.push(row)
        continue
      }
      const aligned = Math.abs(last.boxes?.[0]?.x - row.boxes?.[0]?.x) < 0.03
      const splitCount = count && /^人(?:员)?证书/.test(right)
      const wrapped =
        last.page === row.page &&
        last.chapter === row.chapter &&
        ((/\([^()]*$/.test(left) && /^[^()]*\)/.test(right)) ||
          (/工程师$/.test(left) && /^\(与/.test(right)) ||
          (/本单$/.test(left) && /^位/.test(right)) ||
          (/(?:得\d+|不得)$/.test(left) && /^分[。)]/.test(right)) ||
          splitCount)
      if (wrapped || (splitCount && aligned && last.page + 1 === row.page)) {
        result[index] = {
          ...prev,
          text: prev.text.trimEnd() + row.text.trim(),
          originals: [...(prev.originals || [prev]), ...(row.originals || [row])],
        }
        continue
      }
    }
    index = result.push(row) - 1
  }
  return result
}

// Only reconnect adjacent PDF lines with an explicit continuation cue.
export function clean(input) {
  const rows = [],
    ignored = []
  let prev
  for (const row of input) {
    const t = row.text.trim()
    if (
      !row.keep &&
      (!t ||
        /^(?:第\s*\d+\s*页(?:\s*共\s*\d+\s*页)?|page\s+\d+(?:\s+of\s+\d+)?|[.·…—_=-]{4,})$/i.test(
          t
        ))
    ) {
      ignored.push(row)
      prev = null
      continue
    }
    if (
      prev &&
      row.page &&
      prev.page === row.page &&
      prev.file === row.file &&
      /\.pdf$/i.test(row.file) &&
      prev.chapter === row.chapter &&
      ((/出口带$/.test(prev.text) && /^宽/.test(t)) ||
        (/类似项目$/.test(prev.text) && /^业绩/.test(t)) ||
        (/扫描件加$/.test(prev.text) && /^盖/.test(t)) ||
        (/精细化$/.test(prev.text) && /^授权/.test(t)) ||
        (/应包含|应包括/.test(prev.text) &&
          !/[。；;]$/.test(prev.text) &&
          /(?:项内容|等内容|项要求)[。；;]?$/.test(t) &&
          Math.abs(prev.boxes?.[0]?.x - row.boxes?.[0]?.x) < 0.03) ||
        (/(?:不少于|不得超过|不超过|至少|不低于|不高于|大于|小于|≥|≤)$/.test(prev.text) &&
          /^[\d一二三四五六七八九十]+(?:\.\d+)?\s*(?:年|月|日|天|小时|分钟|秒|%|个|人|元|万|台|[GMK]bps)/i.test(
            t
          )) ||
        (/(?:必须|应当|严禁|不得|须提供)$/.test(prev.text) &&
          /^[\u4e00-\u9fff]/.test(t) &&
          !/^第.+[条章]/.test(t)))
    ) {
      prev = {
        ...prev,
        text: prev.text.trimEnd() + t,
        originals: [...(prev.originals || [prev]), row],
      }
      rows[rows.length - 1] = prev
    } else {
      rows.push(row)
      prev = row
    }
  }
  return { rows: personnelLines(rows), ignored }
}
export const documentRows = (d) => (d.kind === '招标文件' ? clean(d.rows).rows : offerRows(d.rows))
