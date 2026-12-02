/** Mock mode only: makes a believable file for a name, so every previewer can be tried without a backend. */
import { extOf, mimeForName } from '../lib/previewKind'

const TEXT: Record<string, string> = {
  md: '# Okligon sample\n\nA **Markdown** preview with `inline code`, a [link](https://example.com) and a list:\n\n- Plan the sprint\n- Review the *design*\n- Ship it\n\n> Quoted note\n\n```ts\nconst answer: number = 42\n```\n',
  json: JSON.stringify({ name: 'okligon', version: 1, tags: ['team', 'projects'], nested: { ok: true, count: 3 } }, null, 2) + '\n',
  csv: 'Name,Role,Tasks,Done\nAnna,Designer,12,9\nBence,Developer,18,14\n"Kiss, Dóra",Manager,7,7\nEszter,QA,10,6\n',
  xml: '<?xml version="1.0"?>\n<project name="Okligon">\n  <task id="1" status="open">Write specs</task>\n</project>\n',
  yaml: 'name: okligon\nenvironments:\n  - dev\n  - prod\nretries: 3\n',
  yml: 'name: okligon\nenvironments:\n  - dev\n  - prod\nretries: 3\n',
  cs: 'namespace Okligon;\n\npublic class Greeter\n{\n    public string Hello(string name) => $"Hello, {name}!";\n}\n',
  ts: 'export const greet = (name: string): string => `Hello, ${name}!`\n',
  tsx: 'export function Hello({ name }: { name: string }) {\n  return <p>Hello, {name}!</p>\n}\n',
  js: 'export const greet = (name) => `Hello, ${name}!`\n',
  jsx: 'export const Hello = ({ name }) => <p>Hello, {name}!</p>\n',
  sql: 'SELECT id, name\nFROM project\nWHERE deleted_at IS NULL\nORDER BY name;\n',
  html: '<!doctype html>\n<html>\n  <body><h1>Sample</h1></body>\n</html>\n',
  css: '.card {\n  background: #fff;\n  border: 1px solid #ece6dd;\n}\n',
  log: Array.from({ length: 40 }, (_, i) => `2026-01-${String((i % 28) + 1).padStart(2, '0')} 10:${String(i).padStart(2, '0')}:00 INFO Job ${i} finished`).join('\n') + '\n',
  txt: 'This is a sample text file.\nIt has a few lines.\nYou are previewing it inside Okligon.\n',
}

const blobOf = (parts: BlobPart[], type: string) => new Blob(parts, { type })

function canvasBlob(type: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 600
  const g = canvas.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, 960, 600)
  grad.addColorStop(0, '#F3EFEA')
  grad.addColorStop(1, '#C9A98C')
  g.fillStyle = grad
  g.fillRect(0, 0, 960, 600)
  g.fillStyle = '#6B5646'
  g.font = '600 56px sans-serif'
  g.fillText('Okligon sample image', 170, 310)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No image'))), type))
}

function pdf() {
  const content = 'BT /F1 28 Tf 72 700 Td (Okligon sample PDF) Tj 0 -40 Td /F1 14 Tf (Previewed inside the app.) Tj ET'
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets = objs.map((o, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return blobOf([out], 'application/pdf')
}

function wav() {
  const rate = 8000
  const n = rate * 2
  const buf = new ArrayBuffer(44 + n * 2)
  const v = new DataView(buf)
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true)
  v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true)
  str(36, 'data'); v.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 440 * i) / rate) * 6000, true)
  return blobOf([buf], 'audio/wav')
}

async function zip() {
  const { default: JSZip } = await import('jszip')
  const z = new JSZip()
  z.file('README.md', TEXT.md!)
  z.file('notes.txt', TEXT.txt!)
  z.file('data/people.csv', TEXT.csv!)
  z.file('data/config.json', TEXT.json!)
  z.file('images/logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="#EDE4D8"/><circle cx="100" cy="60" r="36" fill="#9A6B4B"/></svg>')
  z.file('src/app/Greeter.cs', TEXT.cs!)
  z.file('src/app/index.ts', TEXT.ts!)
  z.file('docs/sample.pdf', pdf())
  return z.generateAsync({ type: 'blob', compression: 'DEFLATE' })
}

async function docx() {
  const { default: JSZip } = await import('jszip')
  const z = new JSZip()
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  const p = (t: string, style?: string) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${t}</w:t></w:r></w:p>`
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p('Okligon sample document', 'Heading1')}${p('This Word document was generated in the browser so the preview can be tried without a backend.')}${p('Second paragraph.')}</w:body></w:document>`)
  return z.generateAsync({ type: 'blob', mimeType: mimeForName('a.docx') })
}

async function sheet(ext: string) {
  const XLSX = await import('xlsx')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Name', 'Tasks', 'Done'], ['Anna', 12, 9], ['Bence', 18, 14], ['Eszter', 10, 6]]), 'Team')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Month', 'Hours'], ['Jan', 120], ['Feb', 132], ['Mar', 141]]), 'Hours')
  const bytes = XLSX.write(book, { type: 'array', bookType: ext === 'xls' ? 'biff8' : 'xlsx' }) as ArrayBuffer
  return blobOf([bytes], mimeForName(`a.${ext}`))
}

export async function makeSampleBlob(name: string): Promise<Blob> {
  const ext = extOf(name)
  if (ext === 'svg') return blobOf(['<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="#F3EFEA"/><circle cx="240" cy="150" r="80" fill="#9A6B4B"/></svg>'], 'image/svg+xml')
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return canvasBlob(ext === 'jpg' ? 'image/jpeg' : mimeForName(name))
  if (ext === 'pdf') return pdf()
  if (ext === 'zip') return zip()
  if (ext === 'docx') return docx()
  if (ext === 'xlsx' || ext === 'xls') return sheet(ext)
  if (['wav', 'mp3', 'ogg'].includes(ext)) return wav()
  const text = TEXT[ext]
  if (text) return blobOf([text], ext === 'csv' ? 'text/csv' : 'text/plain')
  return blobOf([`Demo placeholder for "${name}".\nThe real file will come from the backend.\n`], 'application/octet-stream')
}
