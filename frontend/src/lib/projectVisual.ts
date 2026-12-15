import { tr } from '../i18n'
/** The rules of a project's visual identifier, mirroring Services/Projects/ProjectVisual.cs. */

export const PROJECT_CODE_LENGTH = 5

/** What the backend gives a project created without a colour. */
export const DEFAULT_PROJECT_COLOR = '#C87D55'

/** Swatches that sit well on the beige surfaces and stay visible as a small dot. */
export const PROJECT_COLORS: { value: string; name: string }[] = [
  { value: DEFAULT_PROJECT_COLOR, get name() { return tr('Terracotta') } },
  { value: '#A8503A', get name() { return tr('Brick') } },
  { value: '#C2953B', get name() { return tr('Ochre') } },
  { value: '#7E8F5E', get name() { return tr('Olive') } },
  { value: '#5C8A72', get name() { return tr('Sage') } },
  { value: '#4F7F8C', get name() { return tr('Teal') } },
  { value: '#5F739C', get name() { return tr('Slate blue') } },
  { value: '#8A6A8F', get name() { return tr('Plum') } },
  { value: '#B86B7A', get name() { return tr('Dusty rose') } },
  { value: '#7A6A58', get name() { return tr('Taupe') } },
]

/** Applied on every keystroke: uppercase ASCII letters and digits only, never more than five. */
export const formatProjectCode = (value: string) =>
  value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, PROJECT_CODE_LENGTH)

export const isProjectCode = (value: string) => /^[A-Z0-9]{5}$/.test(value)

export const projectCodeError = (code: string) =>
  isProjectCode(code) ? null
    : code ? tr('Enter exactly {{PROJECT_CODE_LENGTH}} characters ({{value}} more).', { PROJECT_CODE_LENGTH, value: PROJECT_CODE_LENGTH - code.length })
      : tr('This field is required.')

/** `#RRGGBB` in uppercase, or null. The leading `#` may be left out while typing. */
export function parseHexColor(value: string): string | null {
  const hex = value.trim().replace(/^#/, '')
  return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toUpperCase()}` : null
}
