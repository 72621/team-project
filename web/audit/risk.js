export const labels = ['废标风险', '不符合要求', '缺失材料', '待人工复核', '符合要求']
export function bucket(i) {
  if (i.status === '符合要求') return '符合要求'
  if (i.status === '不适用') return '不适用'
  if (i.status === '检查失败') return '待人工复核'
  if (i.category === '废标项') return '废标风险'
  if (
    /(?:缺少|未提交|未提供|缺失|未附).{0,10}(?:证明材料|证书|营业执照|附件|声明函|授权书|资质文件|合同复印件|清单)/.test(
      i.reason || ''
    )
  )
    return '缺失材料'
  return i.status === '不符合要求' ? '不符合要求' : '待人工复核'
}
export function prioritize(a, b) {
  const rank = (i) => (i.status === '不适用' ? 10 : labels.indexOf(bucket(i)))
  const order = { 高: 0, 中: 1, 低: 2 }
  return rank(a) - rank(b) || (order[a.level] ?? 3) - (order[b.level] ?? 3)
}
