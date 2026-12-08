import {
  createPointerLockSession,
  type InputControlSession,
} from '../input/InputControlSession'

export interface VirtualMoveVector {
  readonly x: number
  readonly y: number
  readonly sprint: boolean
}

/**
 * PlayerInput.ts
 * Centralised keyboard, mouse, and virtual touch event manager.
 * Phase 3 addition: right mouse button (aim mode) detection.
 */
export class PlayerInput {
  private readonly listeners = new AbortController()
  readonly session: InputControlSession
  private readonly ownsSession: boolean
  private readonly unsubscribeSession: () => void

  dispose(): void {
    this.unsubscribeSession()
    if (this.ownsSession) this.session.dispose()
    this.listeners.abort()
    this.clear()
  }

  clear(): void {
    for (const key of Object.keys(this.keys)) delete this.keys[key]
    this._physicalLeftButtonDown = this._virtualLeftButtonDown = false
    this._rightButtonDown = this._aimKeyDown = this._virtualRightButtonDown = false
    this._leftClickTriggered = this._leftClickReleased = this._middleClickTriggered = this._keyETriggered = false
    this._wheelSteps = this._dx = this._dy = 0
    this._virtualMove = null
    this._virtualJump = false
    this._keyPresses.clear()
  }

  private readonly allowUnlockedInput = window.location.search.includes('nolock')
  // Movement & Action keys
  readonly keys: Record<string, boolean> = {}

  // Mouse & virtual combat buttons
  private _physicalLeftButtonDown = false
  private _virtualLeftButtonDown = false
  get isLeftMouseDown(): boolean { return this._physicalLeftButtonDown || this._virtualLeftButtonDown }
  set isLeftMouseDown(value: boolean) {
    this._physicalLeftButtonDown = value
    if (!value) this._virtualLeftButtonDown = false
  }

  private _rightButtonDown = false
  private _aimKeyDown = false
  private _virtualRightButtonDown = false
  /** Aim/shield: the right button, held F key, or virtual touch secondary button. */
  get isRightMouseDown(): boolean { return this._rightButtonDown || this._aimKeyDown || this._virtualRightButtonDown }
  set isRightMouseDown(value: boolean) {
    this._rightButtonDown = value
    if (!value) {
      this._aimKeyDown = false
      this._virtualRightButtonDown = false
    }
  }

  private _leftClickTriggered = false
  private _leftClickReleased = false
  private _middleClickTriggered = false
  private _wheelSteps = 0

  // Accumulated mouse + virtual look deltas since last consume()
  private _dx = 0
  private _dy = 0

  // Virtual touch channels (isolated from physical keyboard/mouse state)
  private _virtualMove: VirtualMoveVector | null = null
  private _virtualJump = false

  // Active control state synced from InputControlSession
  isLocked = false

  private _keyETriggered = false
  private readonly _keyPresses = new Set<string>()

  constructor(session?: InputControlSession) {
    this.ownsSession = !session
    this.session = session ?? createPointerLockSession(this.allowUnlockedInput)
    this.unsubscribeSession = this.session.onActiveChange((active) => {
      if (!active) this.clear()
      this.isLocked = active
    })

    window.addEventListener('keydown', (e) => {
      if (!this.isLocked) return
      // A modal, death or focus change cancels held keys until a new physical press.
      if (e.repeat && !this.keys[e.code]) return
      const freshPress = !this.keys[e.code] && !e.repeat
      if (freshPress) this._keyPresses.add(e.code)
      if (e.code === 'Space') e.preventDefault()
      this.keys[e.code] = true
      if (e.code === 'KeyE' && freshPress) {
        this._keyETriggered = true
      }
      if (e.code === 'KeyF') this._aimKeyDown = true
    }, { signal: this.listeners.signal })
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false
      if (e.code === 'KeyF') this._aimKeyDown = false
    }, { signal: this.listeners.signal })

    if (this.session.mode !== 'touch-active') {
      window.addEventListener('mousedown', (e) => {
        if (!this.isLocked) return
        if (e.button === 0) {
          this._physicalLeftButtonDown = true
          this._leftClickTriggered = true
        }
        if (e.button === 1) {
          // Middle click is reserved for Army Command confirmation while locked.
          if (this.isLocked) {
            e.preventDefault()
            this._middleClickTriggered = true
          }
        }
        if (e.button === 2) {
          this._rightButtonDown = true
        }
      }, { signal: this.listeners.signal })

      window.addEventListener('mouseup', (e) => {
        if (e.button === 0) {
          const wasDown = this._physicalLeftButtonDown
          this._physicalLeftButtonDown = false
          if (this.isLocked && wasDown) this._leftClickReleased = true
        }
        if (e.button === 2) {
          this._rightButtonDown = false
        }
      }, { signal: this.listeners.signal })

      document.addEventListener('mousemove', (e) => {
        if (!this.isLocked) return
        this._dx += e.movementX
        this._dy += e.movementY
      }, { signal: this.listeners.signal })
    }

    window.addEventListener('wheel', (e) => {
      if (!this.isLocked || e.deltaY === 0) return
      // One physical wheel direction becomes one deterministic selection step.
      // Clamp queued steps so trackpads cannot accumulate an unbounded backlog.
      e.preventDefault()
      this._wheelSteps = Math.max(-8, Math.min(8, this._wheelSteps + Math.sign(e.deltaY)))
    }, { passive: false, signal: this.listeners.signal })

    // Prevent context menu from popping up on right-click
    window.addEventListener('contextmenu', (e) => {
      e.preventDefault()
    }, { signal: this.listeners.signal })

    window.addEventListener('blur', () => this.clear(), { signal: this.listeners.signal })

    // Critical: handle pointer lock or active session acquired before PlayerInput existed.
    this.isLocked = this.session.isActive
  }

  get isVirtualJump(): boolean {
    return this._virtualJump
  }

  setVirtualMove(x: number, y: number, sprint: boolean): void {
    if (x === 0 && y === 0) {
      this._virtualMove = null
      return
    }
    this._virtualMove = { x, y, sprint }
  }

  getVirtualMove(): VirtualMoveVector | null {
    return this._virtualMove
  }

  addVirtualLookDelta(dx: number, dy: number): void {
    this._dx += dx
    this._dy += dy
  }

  setVirtualLeftButton(down: boolean): void {
    this._virtualLeftButtonDown = down
  }

  triggerVirtualLeftClick(): void {
    this._leftClickTriggered = true
  }

  triggerVirtualLeftRelease(): void {
    this._leftClickReleased = true
  }

  setVirtualRightButton(down: boolean): void {
    this._virtualRightButtonDown = down
  }

  setVirtualJump(down: boolean): void {
    this._virtualJump = down
  }

  /** Returns true if left click was triggered since last check, then resets flag. */
  consumeLeftClick(): boolean {
    const val = this._leftClickTriggered
    this._leftClickTriggered = false
    return val
  }

  /** Returns true if left click was released since last check, then resets flag. */
  consumeLeftClickRelease(): boolean {
    const val = this._leftClickReleased
    this._leftClickReleased = false
    return val
  }

  /** A UI owns the whole click, including its held state and later physical release. */
  consumeLeftGesture(): void {
    this._physicalLeftButtonDown = false
    this._virtualLeftButtonDown = false
    this._leftClickTriggered = this._leftClickReleased = false
  }

  /** Returns true once for a locked middle-click, then resets the flag. */
  consumeMiddleClick(): boolean {
    const val = this._middleClickTriggered
    this._middleClickTriggered = false
    return val
  }

  /**
   * Returns one queued wheel selection step.
   * -1 = wheel up / previous, +1 = wheel down / next.
   */
  consumeWheelStep(): -1 | 0 | 1 {
    if (this._wheelSteps > 0) {
      this._wheelSteps--
      return 1
    }
    if (this._wheelSteps < 0) {
      this._wheelSteps++
      return -1
    }
    return 0
  }

  /** Returns true if E key was pressed since last check, then resets flag. */
  consumeKeyE(): boolean {
    const val = this._keyETriggered
    this._keyETriggered = false
    this._keyPresses.delete('KeyE')
    return val
  }

  /** Returns true once for each physical key-down edge. Key repeat is ignored. */
  consumeKeyPress(code: string): boolean {
    if (!this._keyPresses.has(code)) return false
    this._keyPresses.delete(code)
    return true
  }

  /** Returns and resets accumulated mouse delta. */
  consumeMouseDelta(): { dx: number; dy: number } {
    const result = { dx: this._dx, dy: this._dy }
    this._dx = 0
    this._dy = 0
    return result
  }

  requestPointerLock(element?: Element): void {
    this.session.acquire(element)
  }
}
