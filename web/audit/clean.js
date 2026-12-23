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
  return { rows, ignored }
}
export const documentRows = (d) => (d.kind === '招标文件' ? clean(d.rows).rows : d.rows)
