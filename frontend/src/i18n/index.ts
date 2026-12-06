import { useSyncExternalStore } from 'react'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { LANGUAGES, type Language } from './languages'
import en from './locales/en.json'
import hu from './locales/hu.json'

export { Flag } from './Flag'
export { LANGUAGES, type Language } from './languages'

const STORAGE_KEY = 'okligon-lang'

const find = (code: string | null | undefined): Language =>
  LANGUAGES.find((language) => language.code === code) ?? LANGUAGES[0]!

function stored() {
  try { return localStorage.getItem(STORAGE_KEY) } catch { return null }
}

/** Mirrors the language onto the document for assistive technology and spell checking. */
function applyToDocument(code: string) {
  document.documentElement.lang = code
}

const dictionaries: Record<Language['code'], Record<string, string>> = { en, hu }

i18n.on('languageChanged', applyToDocument)

// Resources are bundled, so this finishes synchronously, before React mounts.
void i18n.use(initReactI18next).init({
  resources: Object.fromEntries(Object.entries(dictionaries).map(([code, translation]) => [code, { translation }])),
  lng: find(stored()).code,
  fallbackLng: 'en',
  // Keys are the English sentences, so dots and colons are ordinary characters.
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  initAsync: false,
})

export function setLanguage(code: string) {
  const next = find(code).code
  try { localStorage.setItem(STORAGE_KEY, next) } catch { /* private mode: the choice lasts for this visit */ }
  void i18n.changeLanguage(next)
}

/** Translates a key. Call during render or in an event handler, never once at module level. */
export const tr = (key: string, options?: Record<string, unknown>): string => i18n.t(key, options ?? {})

export const dateLocale = () => find(i18n.language).locale

const subscribe = (onChange: () => void) => {
  i18n.on('languageChanged', onChange)
  return () => i18n.off('languageChanged', onChange)
}

/** Re-renders the calling component when the language changes. */
export const useLanguage = () => useSyncExternalStore(subscribe, () => i18n.language)
