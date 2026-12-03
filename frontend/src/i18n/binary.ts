const encoder = new TextEncoder()
/** Interpolation placeholders and markup tags, which must survive the encoding. */
const KEEP = /(\{\{\w+\}\}|<[^>]+>)/

const encodeWord = (word: string) => [...encoder.encode(word)].map((byte) => byte.toString(2).padStart(8, '0')).join(' ')

/** Spells a string as space-separated 8-bit bytes, so that long text can still wrap. */
export const toBinary = (text: string) =>
  text.split(KEEP).map((part, i) => (i % 2 ? part : part.replace(/\S+/g, encodeWord))).join('')

export const binaryFrom = (source: Record<string, string>) =>
  Object.fromEntries(Object.entries(source).map(([key, value]) => [key, toBinary(value)]))
