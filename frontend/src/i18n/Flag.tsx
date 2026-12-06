import type { Language } from './languages'

/** Inline SVG flags: Windows has no flag emoji, so emoji would show up as "GB" / "HU" text. */
export function Flag({ code, className }: { code: Language['code']; className?: string }) {
  return (
    <svg viewBox="0 0 24 16" width={20} height={14} className={className} aria-hidden focusable="false" style={{ borderRadius: 2, boxShadow: '0 0 0 1px rgb(0 0 0 / .12)' }}>
      {code === 'hu' ? (
        <>
          <rect width="24" height="16" fill="#fff" />
          <rect width="24" height="5.34" fill="#cd2a3e" />
          <rect y="10.66" width="24" height="5.34" fill="#436f4d" />
        </>
      ) : (
        <>
          <clipPath id="flag-uk"><rect width="24" height="16" /></clipPath>
          <g clipPath="url(#flag-uk)">
            <rect width="24" height="16" fill="#012169" />
            <path d="M0 0 24 16M24 0 0 16" stroke="#fff" strokeWidth="3.2" />
            <path d="M0 0 24 16M24 0 0 16" stroke="#c8102e" strokeWidth="1.1" />
            <path d="M12 0v16M0 8h24" stroke="#fff" strokeWidth="5.4" />
            <path d="M12 0v16M0 8h24" stroke="#c8102e" strokeWidth="3.2" />
          </g>
        </>
      )}
    </svg>
  )
}
