import { useMemo, useSyncExternalStore } from 'react'

function subscribe(onChange: () => void) {
  const timer = window.setInterval(onChange, 60_000)
  return () => window.clearInterval(timer)
}
const dayNow = () => new Date().toDateString()

/** The current day (at midnight), following the clock while the screen stays open. */
export function useToday(): Date {
  const day = useSyncExternalStore(subscribe, dayNow)
  return useMemo(() => new Date(day), [day])
}
