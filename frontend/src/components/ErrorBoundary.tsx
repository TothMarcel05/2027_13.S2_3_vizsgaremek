import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { tr } from '../i18n'
import { Button } from './ui/core'

interface Props {
  children: ReactNode
  /** `root` fills the screen; `route` sits inside the app shell, so the navigation stays usable. */
  scope?: 'root' | 'route'
}

interface State {
  error: Error | null
}

const reload = () => window.location.reload()

/**
 * Catches render errors below it and shows a reload screen in place of a blank page.
 * A class component on purpose: React has no hook that catches render errors.
 * Give a route-level boundary a `key` that changes on navigation, so moving to another page clears it.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null }

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Render error', error, info.componentStack)
  }

  private readonly reset = () => this.setState({ error: null })

  override render() {
    const { error } = this.state
    if (!error) return this.props.children
    const root = this.props.scope === 'root'
    return (
      <div role="alert" className={root
        ? 'flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center'
        : 'flex flex-col items-center gap-3 px-6 py-16 text-center'}>
        <span className="empty-icon"><AlertTriangle size={20} aria-hidden /></span>
        <h1 className="text-lg font-medium">{root ? tr('Something went wrong') : tr('This page ran into a problem')}</h1>
        <p className="max-w-sm text-sm text-muted">
          {tr('Reloading usually fixes it. Anything you already saved is kept.')}
        </p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Button variant="primary" icon={<RefreshCw size={15} aria-hidden />} onClick={reload}>{tr('Reload')}</Button>
          {!root && <Button variant="ghost" onClick={this.reset}>{tr('Try again')}</Button>}
        </div>
      </div>
    )
  }
}
