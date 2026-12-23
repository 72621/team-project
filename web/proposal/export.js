export async function downloadPlan(name, parts, method = '协作稿') {
  const { word } = await import('../files.js')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(word({ name, parts, method }, 'proposal'))
  a.download = name + '-审阅稿.docx'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
