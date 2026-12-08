export interface PlatformCapabilities {
  readonly isElectron: boolean
  readonly isTouchMode: boolean
  readonly isIOS: boolean
  readonly isStandalonePwa: boolean
  readonly devicePixelRatio: number
}

export interface PlatformEnvSnapshot {
  readonly protocol: string
  readonly hasElectronBridge: boolean
  readonly search: string
  readonly userAgent: string
  readonly maxTouchPoints: number
  readonly coarsePointer: boolean
  readonly hoverNone: boolean
  readonly displayModeStandalone: boolean
  readonly navigatorStandalone: boolean
  readonly devicePixelRatio: number
}

const IOS_UA_PATTERN = /iPad|iPhone|iPod/
const MAC_UA_PATTERN = /Macintosh/

/** Pure platform capability derivation suitable for Node Vitest boundary tests. */
export function detectPlatformCapabilities(env: PlatformEnvSnapshot): PlatformCapabilities {
  const isElectron = env.protocol === 'sagaburst:' || env.hasElectronBridge
  let isTouchMode = false
  if (!isElectron) {
    const query = new URLSearchParams(env.search)
    const touchOverride = query.get('touch')
    if (touchOverride === '1') {
      isTouchMode = true
    } else if (touchOverride === '0') {
      isTouchMode = false
    } else {
      isTouchMode = env.coarsePointer && env.hoverNone
    }
  }

  const isIOS = IOS_UA_PATTERN.test(env.userAgent)
    || (MAC_UA_PATTERN.test(env.userAgent) && env.maxTouchPoints > 1)
  const isStandalonePwa = env.displayModeStandalone || env.navigatorStandalone
  const devicePixelRatio = Number.isFinite(env.devicePixelRatio) && env.devicePixelRatio > 0
    ? env.devicePixelRatio
    : 1

  return Object.freeze({
    isElectron,
    isTouchMode,
    isIOS,
    isStandalonePwa,
    devicePixelRatio,
  })
}

let cachedCapabilities: PlatformCapabilities | null = null

function readBrowserSnapshot(): PlatformEnvSnapshot {
  if (typeof window === 'undefined') {
    return {
      protocol: '',
      hasElectronBridge: false,
      search: '',
      userAgent: '',
      maxTouchPoints: 0,
      coarsePointer: false,
      hoverNone: false,
      displayModeStandalone: false,
      navigatorStandalone: false,
      devicePixelRatio: 1,
    }
  }
  const win = window as Window & {
    sagaburstCoop?: unknown
  }
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { standalone?: boolean })
    : undefined
  const match = typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null
  return {
    protocol: window.location?.protocol ?? '',
    hasElectronBridge: Boolean(win.sagaburstCoop),
    search: window.location?.search ?? '',
    userAgent: nav?.userAgent ?? '',
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
    coarsePointer: Boolean(match?.('(pointer: coarse)').matches),
    hoverNone: Boolean(match?.('(hover: none)').matches),
    displayModeStandalone: Boolean(match?.('(display-mode: standalone)').matches),
    navigatorStandalone: nav?.standalone === true,
    devicePixelRatio: window.devicePixelRatio,
  }
}

/** Browser singleton cache for platform capabilities. */
export function platformCapabilities(): PlatformCapabilities {
  cachedCapabilities ??= detectPlatformCapabilities(readBrowserSnapshot())
  return cachedCapabilities
}

/** Writes the single CSS scoping attributes onto `document.documentElement`. */
export function applyPlatformDocumentAttributes(
  caps: Pick<PlatformCapabilities, 'isTouchMode' | 'isStandalonePwa'>,
): void {
  if (typeof document === 'undefined' || !document.documentElement) return
  document.documentElement.dataset.inputMode = caps.isTouchMode ? 'touch' : 'desktop'
  document.documentElement.dataset.standalonePwa = caps.isStandalonePwa ? '1' : '0'
}
