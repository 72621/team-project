import test from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'
import { DOMParser } from '@xmldom/xmldom'
import { decode, kinds, replaceDocs } from '../audit/input.js'
import { custom, extract, builtins, presets } from '../audit/parse.js'
globalThis.DOMParser = DOMParser
const file = (s, name = '示例.txt') => new File([s], name)
const archive = (parts) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])))

test('七类文件，分段保留 521 行、章节及批量替换', async () => {
  assert.equal(kinds.length, 7)
  const progress = []
  const a = await decode(file('第一章 资格\n' + '信用证明\n'.repeat(520)), kinds[0], (p) =>
    progress.push(p)
  )
  assert.equal(a.rows.length, 521)
  assert.equal(a.rows.at(-1).chapter, '第一章 资格')
  assert.equal(a.rows.at(-1).loc, '第 521 行')
  assert.ok(progress.some((p) => p > 0 && p < 1))
  const [b, c, d] = await Promise.all(['乙', '丙', '丁'].map((s) => decode(file(s), kinds[1])))
  assert.deepEqual(replaceDocs([a, b], [c, d], a.id), [c, d, b])
  assert.throws(() => replaceDocs([b], [c], a.id))
})
test('DOCX 原文表格、段落、图片警告，无推测页码', async () => {
  const p = (s) => '<w:p><w:r><w:t>' + s + '</w:t></w:r></w:p>'
  const xml =
    '<w:document xmlns:w="urn:test"><w:body>' +
    p('第二章 技术') +
    '<w:tbl><w:tr><w:tc>' +
    p('型号') +
    '</w:tc><w:tc>' +
    p('ABC') +
    '</w:tc></w:tr></w:tbl><w:p><w:drawing/></w:p></w:body></w:document>'
  const d = await decode(file(archive({ 'word/document.xml': xml }), '表.docx'), kinds[0])
  assert.equal(d.rows.length, 2)
  assert.equal(d.rows[1].text, '型号 | ABC')
  assert.equal(d.rows[1].loc, '表 1 · 第 1 行')
  assert.equal(d.rows[1].page, null)
  assert.match(d.warnings[0], /图片/)
})
test('XLSX 工作表关系、共享字符串、内联文本和数值', async () => {
  const data = archive({
    'xl/workbook.xml': '<workbook xmlns:r="urn:test"><sheet name="评分" r:id="s"/></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="s" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>业绩</t></si></sst>',
    'xl/worksheets/sheet2.xml':
      '<worksheet><row r="12"><c t="s"><v>0</v></c><c t="inlineStr"><is><t>满分</t></is></c><c><v>5</v></c></row></worksheet>',
  })
  const d = await decode(file(data, '评分.xlsx'), kinds[0])
  assert.equal(d.rows[0].loc, '评分 · 第 12 行')
  assert.equal(d.rows[0].text, '业绩 | 满分 | 5')
})
test('18 类条款、合并同文并保留全部来源、澄清待确认', async () => {
  const a = await decode(
    file(
      '项目名称\n公告发布日期\n招标文件获取时间\n开标时间\n资格审查办法\n废标\n财务报告\n企业信誉查询\n商务要求\n技术参数\n项目经理\n人员证书\n设备检测报告\n固定格式\n评分表\n质保期3年\n必须提供证明\n一级标题\n质保期3年'
    ),
    kinds[0]
  )
  const b = await decode(file('质保期5年', '澄清.txt'), kinds[0])
  const rules = extract([...a.rows, ...b.rows])
  assert.equal(new Set(rules.map((r) => r.name)).size, 18)
  const warranty = rules.filter((r) => r.name.includes('售后'))
  assert.equal(warranty.length, 2)
  assert.equal(warranty[0].sources.length, 2)
  assert.ok(warranty.every((r) => !r.enabled && r.conflict))
})
test('场景 14：人工规则结构与草稿执行门槛', () => {
  const row = { file: '扫描.png', chapter: '', loc: '图片', text: '项 目 名 称 测试', scan: true }
  assert.equal(extract([row])[0].source.text, row.text)
  const d = custom('请检查商务册、技术册、售后服务方案中的质保期是否完全一致')
  assert.equal(d.enabled, false)
  assert.equal(d.origin, '自定义')
  assert.equal(d.scope, '商务册,技术册,售后服务方案')
  assert.match(d.fields, /保修期限/)
  assert.equal(d.category, '商务')
  assert.equal(presets.length, 8)
  assert.equal(builtins().length, 39)
  assert.equal(custom('请检查信用中国的日期').category, '资格')
  assert.equal(custom('核对设备型号').category, '技术')
  assert.equal(custom('检查质量保证方案').category, '技术')
})
test('场景 16：损坏扫描件没有可用证据且必须提示失败', async (t) => {
  globalThis.createImageBitmap = async () => {
    throw Error('invalid')
  }
  t.after(() => delete globalThis.createImageBitmap)
  const d = await decode(file('invalid', '扫描.png'), kinds[2])
  assert.equal(d.rows.length, 0)
  assert.match(d.warnings[0], /失败/)
})

test('独立入口可以编译文件与规则组件', async () => {
  const { build } = await import('vite')
  const { fileURLToPath } = await import('node:url')
  const result = await build({
    root: fileURLToPath(new URL('../', import.meta.url)),
    logLevel: 'error',
    build: {
      write: false,
      minify: false,
      rollupOptions: { input: fileURLToPath(new URL('./intake.html', import.meta.url)) },
    },
  })
  assert.ok(result.output.some((file) => file.fileName.endsWith('intake.html')))
})
