import { useTheme } from '../lib/theme'

const SRC = {
  light: { logo: '/OkligonBlackLogoTransparent.png', icon: '/OkligonBlackIconTransparent.png' },
  dark: { logo: '/OkligonWhiteLogoTransparent.png', icon: '/OkligonWhiteIconTransparent.png' },
} as const

interface BrandLogoProps {
  /** `logo` is the stacked mark with wordmark, `icon` the compact mark. */
  variant?: 'logo' | 'icon'
  /** Pass an empty string when visible text next to the image already names the brand. */
  alt?: string
}

/** Okligon brand image matching the active theme: black assets in light mode, white in dark mode. */
export function BrandLogo({ variant = 'logo', alt = 'Okligon' }: BrandLogoProps) {
  const { theme } = useTheme()
  const icon = variant === 'icon'
  return (
    <img src={SRC[theme][variant]} alt={alt} className={icon ? 'brand-mark' : 'brand-logo'}
      width={icon ? 36 : undefined} height={icon ? 36 : undefined} />
  )
}
