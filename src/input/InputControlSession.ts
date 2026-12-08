export type InputControlMode = 'pointer-lock' | 'touch-active'

export interface InputControlSession {
  readonly mode: InputControlMode
  readonly isActive: boolean
  readonly requiresPointerLock: boolean
  acquire(target?: Element): void
  release(reason?: string): void
  onActiveChange(listener: (active: boolean) => void): () => void
  dispose(): void
}

/**
 * Wraps the desktop Pointer Lock lifecycle (`document.pointerLockElement !== null || allowUnlockedInput`)
 * while preserving exact existing desktop behavior.
 */
export function createPointerLockSession(allowUnlockedInput: boolean): InputControlSession {
  const listeners = new Set<(active: boolean) => void>()
  const controller = new AbortController()
  let disposed = false

  const readActive = (): boolean => {
    const locked = typeof document !== 'undefined' && document.pointerLockElement !== null
    return locked || allowUnlockedInput
  }

  let active = readActive()

  const sync = (): void => {
    if (disposed) return
    const next = readActive()
    if (next === active) return
    active = next
    for (const listener of [...listeners]) listener(active)
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('pointerlockchange', sync, { signal: controller.signal })
  }

  return {
    mode: 'pointer-lock',
    get isActive(): boolean {
      return active
    },
    requiresPointerLock: true,
    acquire(target?: Element): void {
      if (disposed) return
      const el = target
        || (typeof document !== 'undefined' ? (document.querySelector?.('canvas') || document.body) : null)
      try {
        const result = el?.requestPointerLock?.()
        if (result && typeof (result as Promise<void>).catch === 'function') {
          ;(result as Promise<void>).catch(() => {})
        }
      } catch {
        // Ignore pointer lock rejection when outside a user gesture.
      }
    },
    release(): void {
      if (disposed || typeof document === 'undefined') return
      try {
        document.exitPointerLock?.()
      } catch {
        // Ignore exitPointerLock errors when not locked.
      }
    },
    onActiveChange(listener: (nextActive: boolean) => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      controller.abort()
      listeners.clear()
    },
  }
}

/**
 * Explicit active/inactive control session for touch devices where Pointer Lock is unsupported.
 * Starts inactive until the scene calls `acquire()`.
 */
export function createTouchControlSession(): InputControlSession {
  const listeners = new Set<(active: boolean) => void>()
  let active = false
  let disposed = false

  const setActive = (next: boolean): void => {
    if (disposed || next === active) return
    active = next
    for (const listener of [...listeners]) listener(active)
  }

  return {
    mode: 'touch-active',
    get isActive(): boolean {
      return active
    },
    requiresPointerLock: false,
    acquire(): void {
      setActive(true)
    },
    release(): void {
      setActive(false)
    },
    onActiveChange(listener: (nextActive: boolean) => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      if (active) {
        active = false
        for (const listener of [...listeners]) listener(false)
      }
      listeners.clear()
    },
  }
}
