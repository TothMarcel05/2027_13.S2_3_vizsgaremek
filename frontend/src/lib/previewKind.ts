/** Which previewer a file gets, decided by its extension (MIME types are often empty or generic). */
export type PreviewKind = 'image' | 'pdf' | 'markdown' | 'csv' | 'text' | 'zip' | 'docx' | 'sheet' | 'audio' | 'video' | 'none'

const GROUPS: Record<Exclude<PreviewKind, 'none'>, string[]> = {
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'],
  pdf: ['pdf'],
  markdown: ['md', 'markdown'],
  csv: ['csv'],
  text: ['txt', 'json', 'xml', 'yaml', 'yml', 'cs', 'ts', 'tsx', 'js', 'jsx', 'sql', 'html', 'css', 'log'],
  zip: ['zip'],
  docx: ['docx'],
  sheet: ['xlsx', 'xls'],
  audio: ['mp3', 'wav', 'ogg'],
  video: ['mp4', 'webm', 'mov'],
}

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
  pdf: 'application/pdf', zip: 'application/zip', csv: 'text/csv', md: 'text/markdown', json: 'application/json',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel',
}

export const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '')

export function previewKindOf(name: string): PreviewKind {
  const ext = extOf(name)
  for (const [kind, list] of Object.entries(GROUPS)) if (list.includes(ext)) return kind as PreviewKind
  return 'none'
}

export const mimeForName = (name: string) => MIME[extOf(name)] ?? 'application/octet-stream'

/** Above this the preview waits for the user to agree before downloading the whole file. */
export const LARGE_FILE_BYTES = 30 * 1024 * 1024

/** The browser plays or renders these by their MIME type, so a generic one has to be replaced. */
export const isGenericMime = (mime: string) => !mime || mime === 'application/octet-stream' || mime === 'text/plain'

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const MARK = '@@CODE'

function inline(raw: string) {
  const codes: string[] = []
  let s = esc(raw).replace(/`([^`]+)`/g, (_, c: string) => { codes.push(c); return `${MARK}${codes.length - 1}@@` })
  s = s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
  return s.replace(new RegExp(`${MARK}(\\d+)@@`, 'g'), (_, i: string) => `<code>${codes[Number(i)]}</code>`)
}

/** A small Markdown subset. All input is escaped first, so the result is safe to inject. */
export function markdownToHtml(src: string) {
  const out: string[] = []
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  let list: 'ul' | 'ol' | null = null
  let para: string[] = []
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = [] } }
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null } }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (line.startsWith('```')) {
      flushPara(); closeList()
      const code: string[] = []
      for (i++; i < lines.length && !lines[i]!.startsWith('```'); i++) code.push(lines[i]!)
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`)
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    const li = /^\s*([-*+]|\d+\.)\s+(.*)$/.exec(line)
    if (h) { flushPara(); closeList(); out.push(`<h${h[1]!.length}>${inline(h[2]!)}</h${h[1]!.length}>`) }
    else if (/^\s*([-*_]\s*){3,}$/.test(line)) { flushPara(); closeList(); out.push('<hr>') }
    else if (li) {
      flushPara()
      const kind = /\d/.test(li[1]!) ? 'ol' : 'ul'
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind }
      out.push(`<li>${inline(li[2]!)}</li>`)
    } else if (/^>\s?/.test(line)) { flushPara(); closeList(); out.push(`<blockquote>${inline(line.replace(/^>\s?/, ''))}</blockquote>`) }
    else if (!line.trim()) { flushPara(); closeList() }
    else { closeList(); para.push(line.trim()) }
  }
  flushPara(); closeList()
  return out.join('\n')
}

/** Strips anything executable from HTML produced by a converter. */
export function sanitizeHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script,style,iframe,object,embed,link,meta,form').forEach((n) => n.remove())
  doc.body.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      const value = attr.value.trim().toLowerCase()
      if (attr.name.startsWith('on') || (['href', 'src', 'xlink:href'].includes(attr.name) && /^(javascript|vbscript|data:text)/.test(value))) el.removeAttribute(attr.name)
    }
    if (el.tagName === 'A') { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer') }
  })
  return doc.body.innerHTML
}
