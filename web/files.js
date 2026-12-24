import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
export async function read(file) {
  if (file.size > 24 * 1024 * 1024) throw Error('文件超过 24 MB，请分章节导入。')
  const data = new Uint8Array(await file.arrayBuffer()),
    out = []
  const ext = file.name.toLowerCase().split('.').at(-1)
  if (ext === 'docx') {
    const part = unzipSync(data, {
      filter: (x) => x.name === 'word/document.xml' && x.originalSize < 30000000,
    })['word/document.xml']
    if (!part) throw Error('请使用未加密的 DOCX 正文。')
    const xml = new DOMParser().parseFromString(strFromU8(part), 'application/xml')
    for (const p of xml.getElementsByTagNameNS('*', 'p')) {
      const s = Array.from(p.getElementsByTagNameNS('*', 't'), (n) => n.textContent)
        .join('')
        .trim()
      if (s) out.push(s)
    }
  } else if (ext === 'pdf') {
    const pdf = await import('pdfjs-dist')
    pdf.GlobalWorkerOptions.workerSrc = (
      await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    ).default
    const doc = await pdf.getDocument({
      data,
      cMapUrl: import.meta.env.BASE_URL + 'cmaps/',
      cMapPacked: true,
      isEvalSupported: false,
      useSystemFonts: true,
    }).promise
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i)
        out.push('【' + file.name.slice(0, 55) + ' 第' + i + '页】')
        let line = ''
        for (const item of (await page.getTextContent()).items) {
          line += item.str || ''
          if (item.hasEOL && line.trim()) {
            out.push(line.trim())
            line = ''
          }
        }
        if (line.trim()) out.push(line.trim())
      }
    } finally {
      await doc.destroy()
    }
  } else if (['txt', 'md'].includes(ext)) {
    try {
      out.push(new TextDecoder('utf8', { fatal: true }).decode(data))
    } catch {
      out.push(new TextDecoder('gb18030').decode(data))
    }
  } else throw Error('请使用 DOCX、文本 PDF、TXT 或 MD 格式。')
  const text = out.join('\n').trim()
  if (!text.replace(/【.+?】/g, '').trim())
    throw Error('未提取到有效文字，扫描件需先进行文字识别。')
  if (text.length > 400000) throw Error('提取到的内容超过 40 万字，请分章节导入。')
  return { text }
}
export function word(p, kind) {
  const rows = []
  function add(s, level = 0) {
    const size = [22, 38, 30, 24][level],
      color = ['253451', '162441', 'C02435', '263C5A'][level]
    for (const line of String(s).split('\n')) {
      const t = line
        .replace(/[\x00-\x08\x0b-\x1f]/g, '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
      rows.push(
        '<w:p><w:pPr>' +
          (level ? '<w:keepNext/>' : '') +
          '<w:spacing w:after="100" w:before="' +
          (level ? 190 : 0) +
          '" w:line="330"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="微软雅黑"/>' +
          (level ? '<w:b/>' : '') +
          '<w:color w:val="' +
          color +
          '"/><w:sz w:val="' +
          size +
          '"/></w:rPr><w:t xml:space="preserve">' +
          t +
          '</w:t></w:r></w:p>'
      )
    }
  }
  add(p.name, 1)
  add(
    {
      proposal: '政企解决方案与需求应答',
      v2: '质检报告 V2',
      draft: '政企解决方案',
      audit: '投标文件质检报告',
      bid: '投标应答稿',
      tender: '招标要求清单',
    }[kind] +
      '　' +
      (p.demo ? '模拟项目　' : '') +
      '初稿待审'
  )
  if (kind === 'proposal') {
    add(p.method)
    for (const [i, r] of p.parts.entries()) {
      add(i + 1 + '　' + r.title, 2)
      if (r.context) add(r.context)
      add(r.text)
      if (r.author) add('最后修订　' + r.role + ' · ' + r.author + '　' + (r.note || ''))
    }
  } else if (kind === 'v2') {
    for (const table of p.tables) {
      add(table.name, 2)
      for (const row of table.rows.slice(1))
        add(row.map((v, i) => table.rows[0][i] + '：' + v).join('　'))
    }
  } else if (kind === 'draft') {
    add('实施思路', 2)
    if (p.context) add(p.context)
    add(p.draft.intro)
    add('逐条应答', 2)
    p.draft.rows.forEach((r, i) => {
      add(i + 1 + '　' + r.title + '　' + r.kind, 3)
      add(r.loc + '　' + r.text)
      add('拟应答　' + r.answer)
      add('依据　' + (r.source || '待补证'))
    })
    add('报价与送审', 2)
    add('产品规格、数量、单价、折扣与服务期请商务负责人审核。履约能力和合规承诺须人工确认。')
  } else if (kind === 'audit') {
    const a = p.versions.at(-1)
    add(
      'V' +
        p.versions.length +
        '　已定位 ' +
        a.covered +
        ' / ' +
        a.total +
        ' 条应答，待核 ' +
        a.issues.length +
        ' 项',
      2
    )
    if (p.versions.length > 1) {
      const prev = p.versions.at(-2).issues,
        now = a.issues
      const same = now.filter((x) => prev.some((y) => y.key === x.key)).length
      add(
        '较上一版未再检出 ' +
          (prev.length - same) +
          ' 项，仍存在 ' +
          same +
          ' 项，新增 ' +
          (now.length - same) +
          ' 项。'
      )
    }
    a.issues.forEach((x, i) => {
      add(i + 1 + '　' + x.level + '风险　' + x.category + '　' + x.title, 3)
      add(x.why)
      add(x.req.loc + '　' + x.req.text)
      if (x.doc) add(x.doc.loc + '　' + x.doc.text)
      if (x.extra) add(x.extra)
      add('建议　' + x.fix)
    })
    add('应答索引', 2)
    for (const m of a.mapping) add(m.req.loc + '　' + m.req.title + '　' + (m.doc?.loc || '未定位'))
    add('定位到相关文字不代表满足要求，请人工核实。')
  } else add(p[kind])
  const buf = zipSync({
    '[Content_Types].xml': strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
    ),
    '_rels/.rels': strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    ),
    'word/document.xml': strToU8(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        rows.join('') +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1200" w:bottom="1200" w:left="1200" w:right="1200"/></w:sectPr></w:body></w:document>'
    ),
  })
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
}
