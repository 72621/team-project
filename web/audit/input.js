import { office } from './office.js'

async function withTimeout(task) {
  let timer
  try {
    return await Promise.race([
      task,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('识别超时，请检查本地 OCR 资源')), 90000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export const kinds = [
  '招标文件',
  '投标文件',
  '资格文件',
  '商务文件',
  '技术文件',
  '人员证明',
  '设备证明',
]
export const accept = '.pdf,.docx,.xlsx,.png,.jpg,.jpeg,.txt'
export function replaceDocs(docs, items, id) {
  if (id && !docs.some((d) => d.id === id)) throw Error('原文件已移除')
  // Input.vue assigns the uploaded document ID after enhanced parsing.
  for (const d of items)
    if (d.revision) {
      for (const group of [d.rows, d.units, d.ignoredRows])
        for (const row of group || []) row.docId = d.id
    }
  return id ? docs.flatMap((d) => (d.id === id ? items : [d])) : [...docs, ...items]
}

async function loadPdf(bytes) {
  const pdf = await import('pdfjs-dist')
  pdf.GlobalWorkerOptions.workerSrc = (
    await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ).default
  return pdf.getDocument({
    data: bytes,
    cMapUrl: import.meta.env.BASE_URL + 'cmaps/',
    cMapPacked: true,
    isEvalSupported: false,
  }).promise
}
async function render(page, canvas) {
  const view = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({
    scale: Math.min(2.5, 3000 / Math.max(view.width, view.height)),
  })
  canvas.width = viewport.width
  canvas.height = viewport.height
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
  return canvas
}
export async function previewPdf(file, page, canvas) {
  const pdf = await loadPdf(new Uint8Array(await file.arrayBuffer()))
  try {
    await render(await pdf.getPage(page), canvas)
  } finally {
    await pdf.destroy()
  }
}

export async function decode(file, kind, progress = () => {}) {
  const ext = file.name.split('.').pop().toLowerCase()
  if (!accept.split(',').includes('.' + ext)) throw Error('不支持此文件格式')
  const id = crypto.randomUUID(),
    revision = crypto.randomUUID(),
    units = []
  function unit(kind, loc, page, start, reason = '', unknownTotal = false) {
    const rowIds = rows.slice(start).map((r) => r.rowId)
    const status = reason ? (rowIds.length ? 'partial' : 'failed') : rowIds.length ? 'ok' : 'blank'
    units.push({
      id: revision + '/u' + units.length,
      docId: id,
      revision,
      kind,
      loc,
      page,
      rowIds,
      status,
      reason,
      unknownTotal,
    })
  }
  const rows = [],
    warnings = []
  let chapter = '',
    worker
  const warn = (msg) => warnings.push(msg)
  function add(
    raw,
    loc,
    {
      page = null,
      scan = false,
      heading = false,
      chapter: section,
      unitKind,
      reason,
      unknownTotal,
      ...info
    } = {}
  ) {
    const text = raw.trim()
    const start = rows.length
    if (!/[\p{L}\p{N}]/u.test(text)) {
      if (unitKind) unit(unitKind, loc, page, start, reason, unknownTotal)
      return
    }
    if (
      heading ||
      (!info.cells &&
        /^(第[一二三四五六七八九十百\d]+[章节篇册]|[一二三四五六七八九十]+、|[1-9]\d*[.、\s](?!\d)).{1,70}$/.test(
          text
        ))
    )
      chapter = section ?? text
    rows.push({
      ...info,
      docId: id,
      revision,
      rowId: revision + '/r' + start,
      start: 0,
      end: text.length,
      method: scan ? 'OCR' : '浏览器文本',
      file: file.name,
      kind,
      loc,
      page,
      chapter: section ?? chapter,
      text,
      scan,
    })
    if (unitKind) unit(unitKind, loc, page, start, reason, unknownTotal)
  }
  async function lines(text, label = '', options = {}) {
    const list = text.split(/\r\n?|\n/)
    for (let i = 0; i < list.length; i++) {
      add(list[i], label + '第 ' + (i + 1) + ' 行', options)
      if ((i + 1) % 200 === 0) {
        if (!label) progress((i + 1) / list.length)
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    }
  }
  async function scan(image, page) {
    const label = page ? '第 ' + page + ' 页' : '图片'
    try {
      if (!worker) {
        const { createWorker } = await import('tesseract.js')
        const root = new URL(import.meta.env.BASE_URL + 'ocr/', location.href).href
        worker = await withTimeout(
          createWorker('chi_sim+eng', 1, {
            workerPath: root + 'worker.min.js',
            corePath: root,
            langPath: root,
            workerBlobURL: false,
            errorHandler: () => {},
          })
        )
      }
      const { data } = await withTimeout(worker.recognize(image, {}, { text: true, blocks: true }))
      if (!/[\p{L}\p{N}]/u.test(data.text) || data.confidence < 45)
        throw Error('无可靠文字，请上传清晰扫描件')
      const fragments = data.blocks?.flatMap((b) => b.paragraphs.flatMap((p) => p.lines)) || []
      if (fragments.length) {
        fragments.forEach(({ text, bbox, confidence }, i) => {
          const { x0, y0, x1, y1 } = bbox
          if (/(?:有效期至|截止日期|到期日)[：:\s]*\d{0,3}$/.test(text.trim()))
            warn(label + ' OCR 第 ' + (i + 1) + ' 行日期疑似截断，请核实')
          if (confidence < 75) warn(label + ' OCR 第 ' + (i + 1) + ' 行置信度低，请人工核实')
          add(text, label + ' · OCR · 第 ' + (i + 1) + ' 行', {
            page,
            scan: true,
            confidence: confidence / 100,
            boxes: [
              {
                x: x0 / image.width,
                y: y0 / image.height,
                w: (x1 - x0) / image.width,
                h: (y1 - y0) / image.height,
              },
            ],
          })
        })
        return
      }
      if (data.confidence < 75) warn(label + ' OCR 置信度低，请人工核实')
      await lines(data.text, label + ' · OCR · ', {
        page,
        scan: true,
        confidence: data.confidence / 100,
      })
    } catch (e) {
      warn(label + ' OCR 失败，需人工核实：' + (e.message || String(e)))
    }
  }
  progress(0)
  try {
    if (ext === 'txt') {
      const bytes = await file.arrayBuffer()
      let text
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        text = new TextDecoder('gb18030').decode(bytes)
      }
      await lines(text, '', { unitKind: 'line' })
    } else if (['docx', 'xlsx'].includes(ext)) {
      await office(new Uint8Array(await file.arrayBuffer()), ext, add, warn, progress)
    } else if (ext === 'pdf') {
      const pdf = await loadPdf(new Uint8Array(await file.arrayBuffer()))
      try {
        for (let i = 1; i <= pdf.numPages; i++) {
          let page
          const start = rows.length,
            w = warnings.length
          try {
            page = await pdf.getPage(i)
            const items = (await page.getTextContent()).items
            const view = page.getViewport({ scale: 1 })
            const lines = pdfLines(items, view)
            if (
              onlyMargins(lines) ||
              lines
                .map((l) => l.text)
                .join('')
                .replace(/[^\p{L}]/gu, '').length < 8
            ) {
              await scan(await render(page, document.createElement('canvas')), i)
              if (rows.length !== start) continue
            }
            lines.forEach(({ text, boxes }, n) =>
              add(text, '第 ' + i + ' 页 · 第 ' + (n + 1) + ' 行', { page: i, boxes })
            )
          } catch (e) {
            warn('第 ' + i + ' 页解析失败，需人工核实：' + e.message)
          } finally {
            if (onlyMargins(rows.slice(start)))
              warn('第 ' + i + ' 页仅识别到页眉或页脚，请核实正文')
            unit('page', '第 ' + i + ' 页', i, start, warnings.slice(w).join('；'))
            page?.cleanup()
            progress(i / pdf.numPages)
          }
        }
      } finally {
        await pdf.destroy()
      }
    } else {
      try {
        const image = await createImageBitmap(file)
        try {
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          canvas.getContext('2d').drawImage(image, 0, 0)
          await scan(canvas, null)
        } finally {
          image.close()
        }
      } catch {
        warn('图片解码失败，请重新上传')
      }
      unit('image', '图片', null, 0, warnings.join('；'))
    }
  } finally {
    await worker?.terminate()
  }
  if (!rows.length && !warnings.length) warn('未识别到有效正文，请人工核实')
  progress(1)
  return { id, revision, units, parser: '浏览器', name: file.name, kind, rows, warnings }
}

// Compose text and page transforms, including rotated pages. Keep each item's
// UTF-16 range relative to the trimmed line for downstream precise selection.
export function pdfLines(items, view) {
  const lines = []
  let text = '',
    boxes = []
  function flush() {
    const offset = text.length - text.trimStart().length,
      length = text.trim().length
    lines.push({
      text: text.trim(),
      boxes: boxes
        .map((b) => ({
          ...b,
          start: Math.max(0, b.start - offset),
          end: Math.min(length, b.end - offset),
        }))
        .filter((b) => b.start < b.end),
    })
    text = ''
    boxes = []
  }
  for (const item of items) {
    if (!item.str && !item.hasEOL) continue
    const start = text.length
    text += item.str || ''
    if (item.str?.trim() && item.transform) {
      const [a, b, c, d, x, y] = item.transform
      const scale = Math.hypot(a, b)
      if (scale > 0 && item.width > 0) {
        const dx = (a * item.width) / scale,
          dy = (b * item.width) / scale
        const corners = [
          [x, y],
          [x + dx, y + dy],
          [x + c, y + d],
          [x + dx + c, y + dy + d],
        ].map(([u, v]) => view.convertToViewportPoint(u, v))
        const xs = corners.map((p) => p[0] / view.width),
          ys = corners.map((p) => p[1] / view.height)
        const left = Math.max(0, Math.min(...xs)),
          top = Math.max(0, Math.min(...ys))
        const w = Math.min(1, Math.max(...xs)) - left,
          h = Math.min(1, Math.max(...ys)) - top
        if (w > 0 && h > 0) boxes.push({ x: left, y: top, w, h, start, end: text.length })
      }
    }
    if (item.hasEOL) flush()
  }
  if (text) flush()
  return lines
}

function onlyMargins(rows) {
  const content = rows.filter((r) => r.text.trim())
  return (
    content.length > 0 &&
    content.every((r) => r.boxes?.length && r.boxes.every((b) => b.y + b.h < 0.09 || b.y > 0.91))
  )
}
