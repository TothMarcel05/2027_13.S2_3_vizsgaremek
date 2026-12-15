import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { BrandLogo } from '../../components/BrandLogo'
import { tr, useLanguage } from '../../i18n'
import { TERMS_TITLE } from './terms'
import { TermsContent } from './TermsContent'

/** Public page at /aszf and /terms, readable signed in or out. */
export function TermsPage() {
  useLanguage()
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-5 py-10">
      <div className="flex items-center justify-between gap-4">
        <Link to="/" className="link inline-flex items-center gap-1.5 text-sm"><ArrowLeft size={16} />{tr('Back to Okligon')}</Link>
        <BrandLogo variant="icon" />
      </div>
      <article className="card flex flex-col gap-5 p-6 sm:p-8">
        <h1 lang="hu" className="display break-words text-3xl">{TERMS_TITLE}</h1>
        <TermsContent />
      </article>
    </main>
  )
}
