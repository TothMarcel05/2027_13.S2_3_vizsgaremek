export interface Language {
  code: 'en' | 'hu'
  /** The language's name in its own language. */
  label: string
  /** Locale used for dates and times. */
  locale: string
}

export const LANGUAGES: readonly Language[] = [
  { code: 'en', label: 'English', locale: 'en-GB' },
  { code: 'hu', label: 'Magyar', locale: 'hu-HU' },
]
