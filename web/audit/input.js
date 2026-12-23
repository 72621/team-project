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
  const rows = [],
    warnings = []
  let chapter = '',
    worker
  const warn = (msg) => warnings.push(msg)
  function add(raw, loc, { page = null, scan = false, heading = false, chapter: section } = {}) {
    const text = raw.trim()
    if (!/[\p{L}\p{N}]/u.test(text)) return
    if (
      heading ||
      /^(第[一二三四五六七八九十百\d]+[章节篇册]|[一二三四五六七八九十]+、|[1-9]\d*[.、\s](?!\d)).{1,70}$/.test(
        text
      )
    )
      chapter = text
    rows.push({ file: file.name, kind, loc, page, chapter: section ?? chapter, text, scan })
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
      const { data } = await withTimeout(worker.recognize(image))
      if (!/[\p{L}\p{N}]/u.test(data.text) || data.confidence < 45)
        throw Error('无可靠文字，请上传清晰扫描件')
      await lines(data.text, label + ' · OCR · ', { page, scan: true })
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
      await lines(text)
    } else if (['docx', 'xlsx'].includes(ext)) {
      await office(new Uint8Array(await file.arrayBuffer()), ext, add, warn, progress)
    } else if (ext === 'pdf') {
      const pdf = await loadPdf(new Uint8Array(await file.arrayBuffer()))
      try {
        for (let i = 1; i <= pdf.numPages; i++) {
          let page
          try {
            page = await pdf.getPage(i)
            let text = ''
            for (const item of (await page.getTextContent()).items)
              text += (item.str || '') + (item.hasEOL ? '\n' : '')
            // Headers and page numbers alone are insufficient on scanned pages.
            if (text.replace(/[^\p{L}]/gu, '').length < 8) {
              const before = rows.length
              await scan(await render(page, document.createElement('canvas')), i)
              if (rows.length !== before) continue
            }
            await lines(text, '第 ' + i + ' 页 · ', { page: i })
          } catch (e) {
            warn('第 ' + i + ' 页解析失败，需人工核实：' + e.message)
          } finally {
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
    }
  } finally {
    await worker?.terminate()
  }
  if (!rows.length && !warnings.length) warn('未识别到有效正文，请人工核实')
  progress(1)
  return { id: crypto.randomUUID(), name: file.name, kind, rows, warnings }
}
