export const maxMaterialChars = 6000
const maxFileBytes = 20 * 1024 * 1024
const maxWordXmlBytes = 4 * 1024 * 1024
const pdfPagesPerRead = 20

function excerpt(text, from) {
  const total = Math.max(1, Math.ceil(text.length / maxMaterialChars))
  if (from > total) throw new Error('请填写 1 到 ' + total + ' 之间的片段编号。')
  const start = (from - 1) * maxMaterialChars
  return { text: text.slice(start, start + maxMaterialChars).trim(), to: from, total, pages: [] }
}

async function readWord(bytes) {
  const { unzipSync } = await import('./vendor/fflate.js')
  const files = unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      if (name !== 'word/document.xml') return false
      if (originalSize > maxWordXmlBytes) throw new Error('DOCX 正文过大，请拆分后导入。')
      return true
    },
  })
  const body = files['word/document.xml']
  if (!body || body.length > maxWordXmlBytes) throw new Error('未找到可读取的 DOCX 正文。')
  const xml = new DOMParser().parseFromString(new TextDecoder().decode(body), 'application/xml')
  if (xml.querySelector('parsererror')) throw new Error('DOCX 正文格式无效。')
  const ns = xml.documentElement.namespaceURI
  return Array.from(xml.getElementsByTagNameNS(ns, 'p'), (paragraph) =>
    Array.from(paragraph.getElementsByTagNameNS(ns, 't'), (run) => run.textContent).join('')
  ).filter((line) => line.trim()).join('\n')
}

async function readPdf(bytes, from) {
  const { getDocument, GlobalWorkerOptions } = await import('./vendor/pdf.min.mjs')
  GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href
  const loading = getDocument({
    data: bytes,
    cMapUrl: new URL('./vendor/cmaps/', import.meta.url).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href,
    isEvalSupported: false,
    useWasm: false,
  })
  try {
    const pdf = await loading.promise
    if (from > pdf.numPages) throw new Error('请填写 1 到 ' + pdf.numPages + ' 之间的 PDF 页码。')
    const limit = Math.min(pdf.numPages, from + pdfPagesPerRead - 1)
    const pages = []
    let text = ''
    let to = from
    let partial = false
    for (let number = from; number <= limit; number++) {
      const page = await pdf.getPage(number)
      const content = await page.getTextContent()
      const pageText = content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim()
      to = number
      if (!pageText) continue
      const separator = text ? '\n\n' : ''
      const available = maxMaterialChars - text.length - separator.length
      if (available < 1) { to = number - 1; break }
      const fragment = pageText.slice(0, available).trimEnd()
      pages.push({ number, text: fragment })
      text += separator + fragment
      if (available < pageText.length) { partial = true; break }
    }
    return { text, to, total: pdf.numPages, pages, partial }
  } finally {
    await loading.destroy()
  }
}

export async function readMaterial(file, from = 1) {
  const format = file.name.split('.').at(-1).toLowerCase()
  if (!['pdf', 'docx', 'txt'].includes(format)) throw new Error('请选择 PDF、DOCX 或 UTF-8 TXT 文件。')
  if (!file.size || file.size > maxFileBytes) throw new Error('请选择 20 MB 以内且非空的文件。')
  if (!Number.isSafeInteger(from) || from < 1) throw new Error('请输入大于 0 的起始页或片段号。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let read
  try {
    if (format === 'pdf') read = await readPdf(bytes, from)
    else if (format === 'docx') read = excerpt(await readWord(bytes), from)
    else read = excerpt(new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim(), from)
  } catch (error) {
    if (error?.name === 'PasswordException') throw new Error('PDF 需要密码，请先解锁后再导入。')
    if (/[\u4e00-\u9fff]/u.test(error?.message || '')) throw error
    throw new Error('无法读取文件，请检查格式是否正确、文件是否完整。')
  }
  return { ...read, name: file.name, format, from }
}
