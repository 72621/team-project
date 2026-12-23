// Normalize bytes before case folding. All bandwidth values are in Mbit/s.
export const bandwidthUnits = {
  'gbyte/s': ['带宽', 8000],
  'mbyte/s': ['带宽', 8],
  'kbyte/s': ['带宽', 0.008],
  'gb/s': ['带宽', 1000],
  'mb/s': ['带宽', 1],
  'kb/s': ['带宽', 0.001],
}
export const normalizeRates = (text) => text.replace(/([GgMmKk])B(?:\/s|ps)\b/g, '$1byte/s')

// Keep the qualifier attached to its number, even in a multi-field response.
export function boundBefore(prefix) {
  const s = prefix.replace(/\s+/g, '')
  if (/(?:并非|不是)(?:不低于|不超过|低于|高于)$/.test(s)) return '?'
  if (/(?:不(?:得|能)?(?:低于|少于|小于)|至少|≥|>=)$/.test(s)) return '>='
  if (/(?:不(?:得|能)?(?:超过|高于|大于)|最多|至多|≤|<=)$/.test(s)) return '<='
  if (/(?:(?:未能?|无法|不能|没有)达到?|不足|低于|少于|小于|<)$/.test(s)) return '<'
  if (/(?:高于|超过|大于|>)$/.test(s)) return '>'
  return '='
}

// Compare the full interval promised by the bidder to the required interval.
// A partial overlap cannot establish compliance.
export function compareBound(op, n, min, max, strictMin = false, strictMax = false) {
  if (op === '?') return null
  const lower = op === '>' || op === '>='
  const upper = op === '<' || op === '<='
  if (
    (!lower && min != null && (n < min || (n === min && (strictMin || op === '<')))) ||
    (!upper && max != null && (n > max || (n === max && (strictMax || op === '>'))))
  )
    return '负偏离'
  if ((lower && max != null) || (upper && min != null)) return null
  if (lower && (n < min || (n === min && strictMin && op !== '>'))) return null
  if (upper && (n > max || (n === max && strictMax && op !== '<'))) return null
  return n === min || n === max ? '无偏离' : '正偏离'
}
