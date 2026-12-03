export interface Language {
  code: string
  /** The language's name in its own script. */
  label: string
  /** Locale used for dates and times. */
  locale: string
  dir: 'ltr' | 'rtl'
}

export const LANGUAGES: readonly Language[] = [
  { code: 'en', label: 'English', locale: 'en-GB', dir: 'ltr' },
  { code: 'hu', label: 'Magyar', locale: 'hu-HU', dir: 'ltr' },
  { code: 'es', label: 'Español', locale: 'es-ES', dir: 'ltr' },
  { code: 'zh', label: '中文', locale: 'zh-CN', dir: 'ltr' },
  { code: 'ar', label: 'العربية', locale: 'ar-u-nu-latn', dir: 'rtl' },
  { code: 'bin', label: '01 Machine Code', locale: 'en-GB', dir: 'ltr' },
  { code: 'eo', label: 'Esperanto', locale: 'eo', dir: 'ltr' },
  { code: 'la', label: 'Latina', locale: 'en-GB', dir: 'ltr' },
  { code: 'egy', label: '𓏞 Hieroglyphica', locale: 'en-GB', dir: 'ltr' },
]
