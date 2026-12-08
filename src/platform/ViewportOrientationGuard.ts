import './orientation-guard.css'
import type { PlatformCapabilities } from './PlatformCapabilities'

export interface ViewportOrientationSample {
  readonly width: number
  readonly height: number
  readonly mediaMatchesPortrait: boolean
}

/**
 * Pure portrait viewport predicate: uses concrete viewport dimensions when valid
 * (handling iPad Split View / soft keyboard reliably), falling back to matchMedia.
 */
export function isPortraitViewport(sample: ViewportOrientationSample): boolean {
  if (
    Number.isFinite(sample.width)
    && Number.isFinite(sample.height)
    && sample.width > 0
    && sample.height > 0
  ) {
    return sample.height > sample.width
  }
  return sample.mediaMatchesPortrait
}

function sampleBrowserViewport(mediaQuery: MediaQueryList | null): ViewportOrientationSample {
  if (typeof window === 'undefined') {
    return { width: 1, height: 1, mediaMatchesPortrait: false }
  }
  const width = window.visualViewport?.width ?? window.innerWidth
  const height = window.visualViewport?.height ?? window.innerHeight
  return {
    width,
    height,
    mediaMatchesPortrait: Boolean(mediaQuery?.matches),
  }
}

/**
 * Global portrait blocker (z-index: 20000) active exclusively in touch mode.
 * Notifies active scenes to clear held input and pause simulation when portrait.
 */
export class ViewportOrientationGuard {
  private readonly enabled: boolean
  private readonly listeners = new Set<(blocked: boolean) => void>()
  private readonly controller = new AbortController()
  private readonly mediaQuery: MediaQueryList | null
  private overlay: HTMLDivElement | null = null
  private _blocked = false
  private disposed = false

  constructor(caps: Pick<PlatformCapabilities, 'isTouchMode'>) {
    this.enabled = caps.isTouchMode
    this.mediaQuery = this.enabled && typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(orientation: portrait)')
      : null

    if (!this.enabled || typeof document === 'undefined' || typeof window === 'undefined') {
      return
    }

    this.overlay = this.createOverlay()
    document.body.appendChild(this.overlay)

    const update = (): void => {
      if (this.disposed) return
      const nextBlocked = isPortraitViewport(sampleBrowserViewport(this.mediaQuery))
      this.applyBlocked(nextBlocked)
    }

    const signal = this.controller.signal
    window.addEventListener('resize', update, { signal })
    window.visualViewport?.addEventListener('resize', update, { signal })
    this.mediaQuery?.addEventListener?.('change', update, { signal })

    this.applyBlocked(isPortraitViewport(sampleBrowserViewport(this.mediaQuery)))
  }

  get blocked(): boolean {
    return this._blocked
  }

  subscribe(listener: (blocked: boolean) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.controller.abort()
    this.overlay?.remove()
    this.overlay = null
    this.listeners.clear()
    this._blocked = false
  }

  private applyBlocked(next: boolean): void {
    const changed = next !== this._blocked
    this._blocked = next
    if (this.overlay) {
      this.overlay.classList.toggle('visible', next)
      this.overlay.setAttribute('aria-hidden', String(!next))
    }
    if (changed) {
      for (const listener of [...this.listeners]) listener(next)
    }
  }

  private createOverlay(): HTMLDivElement {
    const root = document.createElement('div')
    root.id = 'orientation-guard'
    root.setAttribute('role', 'dialog')
    root.setAttribute('aria-modal', 'true')
    root.setAttribute('aria-label', '請將裝置轉為橫向')

    const card = document.createElement('div')
    card.className = 'orientation-guard-card'

    const icon = document.createElement('div')
    icon.className = 'orientation-guard-icon'
    icon.setAttribute('aria-hidden', 'true')
    icon.textContent = '↻'

    const heading = document.createElement('h2')
    heading.textContent = '請將手機／平板轉為橫向'

    const body = document.createElement('p')
    body.textContent = 'SagaBurst 行動版僅支援橫向操作，旋轉裝置後將自動繼續遊戲。'

    card.append(icon, heading, body)
    root.append(card)
    return root
  }
}

let singletonGuard: ViewportOrientationGuard | null = null

export function installViewportOrientationGuard(
  caps: Pick<PlatformCapabilities, 'isTouchMode'>,
): ViewportOrientationGuard {
  singletonGuard ??= new ViewportOrientationGuard(caps)
  return singletonGuard
}

export function getViewportOrientationGuard(): ViewportOrientationGuard | null {
  return singletonGuard
}
