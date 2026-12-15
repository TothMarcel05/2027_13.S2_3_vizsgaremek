import { TERMS_EFFECTIVE_DATE, TERMS_SECTIONS, TERMS_VERSION } from './terms'

/** The body of the ÁSZF, shared by the public page and the registration dialog. */
export function TermsContent() {
  return (
    <div lang="hu" className="flex flex-col gap-5 text-sm leading-relaxed">
      <p className="text-muted">Verzió: {TERMS_VERSION} · Hatályos: {TERMS_EFFECTIVE_DATE}</p>
      {TERMS_SECTIONS.map((section) => (
        <section key={section.title} className="flex flex-col gap-2">
          <h3 className="section-title text-base">{section.title}</h3>
          {section.paragraphs.map((text) => <p key={text}>{text}</p>)}
          {section.items && (
            <ul className="list-disc space-y-1 ps-5">
              {section.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}
