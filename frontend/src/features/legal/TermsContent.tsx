import { useLanguage } from '../../i18n'
import { TERMS_EFFECTIVE_DATE, TERMS_SECTIONS, TERMS_TITLE, TERMS_VERSION } from './terms'
import { TERMS_SECTIONS_EN, TERMS_TITLE_EN } from './termsEn'

export type TermsLang = 'hu' | 'en'

export const termsTitle = (lang: TermsLang) => (lang === 'hu' ? TERMS_TITLE : TERMS_TITLE_EN)

/** The Terms language always follows the global app language. */
export function useTermsLang(): TermsLang {
  return useLanguage() === 'hu' ? 'hu' : 'en'
}

/** The body of the ÁSZF, shared by the public page and the registration dialog. */
export function TermsContent({ lang }: { lang: TermsLang }) {
  const sections = lang === 'hu' ? TERMS_SECTIONS : TERMS_SECTIONS_EN
  return (
    <div lang={lang} className="flex flex-col gap-5 text-sm leading-relaxed">
      <p className="text-muted">
        {lang === 'hu' ? 'Verzió' : 'Version'}: {TERMS_VERSION} · {lang === 'hu' ? 'Hatályos' : 'Effective'}: {TERMS_EFFECTIVE_DATE}
      </p>
      {sections.map((section) => (
        <section key={section.title} className="flex flex-col gap-2">
          <h3 className="section-title text-base break-words">{section.title}</h3>
          {section.paragraphs.map((text) => <p key={text} className="break-words">{text}</p>)}
          {section.items && (
            <ul className="list-disc space-y-1 ps-5">
              {section.items.map((item) => <li key={item} className="break-words">{item}</li>)}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}
