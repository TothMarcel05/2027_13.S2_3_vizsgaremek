import { useState } from 'react'

let pointerDown = false
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { pointerDown = true }, true)
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { pointerDown = false }, true)
}

/**
 * Runs after the current click has landed. A blur fires on pointer down, and showing a message at that
 * moment would move the button being pressed (Cancel, a swatch) out from under the pointer.
 */
function afterClick(run: () => void) {
  if (!pointerDown) return run()
  const done = () => {
    window.removeEventListener('pointerup', done)
    window.removeEventListener('pointercancel', done)
    setTimeout(run)
  }
  window.addEventListener('pointerup', done)
  window.addEventListener('pointercancel', done)
}

/**
 * Shows each field's message once the field has been left, and keeps it current while it is edited.
 * `errors` holds the message of every validated field, or null when it passes. When `scope` changes to
 * a truthy value (a modal opening), the fields count as untouched again.
 */
export function useFieldValidation<K extends string>(errors: Record<K, string | null>, scope: unknown = true) {
  const [touched, setTouched] = useState<ReadonlySet<K>>(() => new Set<K>())
  const [seen, setSeen] = useState(() => scope)
  if (scope !== seen) {
    setSeen(() => scope)
    if (scope) setTouched(new Set<K>())
  }
  return {
    valid: Object.values(errors).every((error) => error === null),
    field: (key: K) => ({
      error: touched.has(key) ? errors[key] : null,
      onBlur: () => afterClick(() => setTouched((set) => (set.has(key) ? set : new Set(set).add(key)))),
    }),
    reset: () => setTouched(new Set<K>()),
  }
}
