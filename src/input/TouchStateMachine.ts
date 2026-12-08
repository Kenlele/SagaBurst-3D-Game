export type TouchSlot = 'joystick' | 'look' | 'attack' | 'secondary' | 'jump'

export const TOUCH_JOYSTICK_DEADZONE = 0.15
export const TOUCH_JOYSTICK_MAX_RADIUS_PX = 56
export const TOUCH_SPRINT_THRESHOLD = 0.85
export const TOUCH_SPRINT_MIN_FORWARD = 0.4
export const TOUCH_LOOK_SCALE = 2.8
export const TOUCH_AIM_LOOK_SCALE = 1.25
export const TOUCH_SECONDARY_CANCEL_OFFSET_PX = 48

export interface TouchMoveSnapshot {
  readonly x: number
  readonly y: number
  readonly sprint: boolean
}

export interface TouchStateSnapshot {
  readonly joystickPointerId: number | null
  readonly lookPointerId: number | null
  readonly attackPointerId: number | null
  readonly secondaryPointerId: number | null
  readonly jumpPointerId: number | null
  readonly move: TouchMoveSnapshot
  readonly secondaryCancelled: boolean
  readonly aiming: boolean
}

export interface TouchPointerReleaseResult {
  readonly slot: TouchSlot | null
  readonly cancelled: boolean
}

const ZERO_MOVE: TouchMoveSnapshot = Object.freeze({ x: 0, y: 0, sprint: false })

/**
 * Pure TypeScript multi-touch state machine (zero DOM / Three.js dependencies).
 * Tracks independent pointerIds per slot so thumb gestures never steal focus.
 */
export class TouchStateMachine {
  private joystickPointerId: number | null = null
  private joystickOriginX = 0
  private joystickOriginY = 0
  private move: TouchMoveSnapshot = ZERO_MOVE

  private lookPointerId: number | null = null
  private lookLastX = 0
  private lookLastY = 0
  private lookDx = 0
  private lookDy = 0

  private attackPointerId: number | null = null
  private jumpPointerId: number | null = null

  private secondaryPointerId: number | null = null
  private secondaryOriginX = 0
  private secondaryOriginY = 0
  private secondaryLastX = 0
  private secondaryLastY = 0
  private secondaryCancelled = false

  private aiming = false

  setAiming(aiming: boolean): void {
    this.aiming = aiming
  }

  handlePointerDown(slot: TouchSlot, pointerId: number, x: number, y: number): boolean {
    if (this.slotForPointer(pointerId) !== null) return false

    switch (slot) {
      case 'joystick':
        if (this.joystickPointerId !== null) return false
        this.joystickPointerId = pointerId
        this.joystickOriginX = x
        this.joystickOriginY = y
        this.move = ZERO_MOVE
        return true
      case 'look':
        if (this.lookPointerId !== null) return false
        this.lookPointerId = pointerId
        this.lookLastX = x
        this.lookLastY = y
        return true
      case 'attack':
        if (this.attackPointerId !== null) return false
        this.attackPointerId = pointerId
        return true
      case 'secondary':
        if (this.secondaryPointerId !== null) return false
        this.secondaryPointerId = pointerId
        this.secondaryOriginX = x
        this.secondaryOriginY = y
        this.secondaryLastX = x
        this.secondaryLastY = y
        this.secondaryCancelled = false
        return true
      case 'jump':
        if (this.jumpPointerId !== null) return false
        this.jumpPointerId = pointerId
        return true
    }
  }

  handlePointerMove(pointerId: number, x: number, y: number): TouchSlot | null {
    if (pointerId === this.joystickPointerId) {
      const dx = x - this.joystickOriginX
      const dy = this.joystickOriginY - y
      const dist = Math.hypot(dx, dy)
      const ratio = Math.min(1, dist / TOUCH_JOYSTICK_MAX_RADIUS_PX)
      if (ratio < TOUCH_JOYSTICK_DEADZONE || dist === 0) {
        this.move = ZERO_MOVE
      } else {
        const nx = dx / dist
        const ny = dy / dist
        const sprint = ratio >= TOUCH_SPRINT_THRESHOLD && ny > TOUCH_SPRINT_MIN_FORWARD
        this.move = { x: nx, y: ny, sprint }
      }
      return 'joystick'
    }

    const scale = this.aiming ? TOUCH_AIM_LOOK_SCALE : TOUCH_LOOK_SCALE

    if (pointerId === this.lookPointerId) {
      this.lookDx += (x - this.lookLastX) * scale
      this.lookDy += (y - this.lookLastY) * scale
      this.lookLastX = x
      this.lookLastY = y
      return 'look'
    }

    if (pointerId === this.secondaryPointerId) {
      const totalDx = x - this.secondaryOriginX
      const totalDy = y - this.secondaryOriginY
      const cancelled = totalDx <= -TOUCH_SECONDARY_CANCEL_OFFSET_PX
        || totalDy <= -TOUCH_SECONDARY_CANCEL_OFFSET_PX
      this.secondaryCancelled = cancelled
      if (!cancelled) {
        this.lookDx += (x - this.secondaryLastX) * scale
        this.lookDy += (y - this.secondaryLastY) * scale
      }
      this.secondaryLastX = x
      this.secondaryLastY = y
      return 'secondary'
    }

    return null
  }

  handlePointerUp(pointerId: number, x: number, y: number): TouchPointerReleaseResult {
    if (pointerId === this.secondaryPointerId) {
      const totalDx = x - this.secondaryOriginX
      const totalDy = y - this.secondaryOriginY
      const cancelled = totalDx <= -TOUCH_SECONDARY_CANCEL_OFFSET_PX
        || totalDy <= -TOUCH_SECONDARY_CANCEL_OFFSET_PX
      this.secondaryPointerId = null
      this.secondaryCancelled = false
      return { slot: 'secondary', cancelled }
    }
    if (pointerId === this.joystickPointerId) {
      this.joystickPointerId = null
      this.move = ZERO_MOVE
      return { slot: 'joystick', cancelled: false }
    }
    if (pointerId === this.lookPointerId) {
      this.lookPointerId = null
      return { slot: 'look', cancelled: false }
    }
    if (pointerId === this.attackPointerId) {
      this.attackPointerId = null
      return { slot: 'attack', cancelled: false }
    }
    if (pointerId === this.jumpPointerId) {
      this.jumpPointerId = null
      return { slot: 'jump', cancelled: false }
    }
    return { slot: null, cancelled: false }
  }

  /** Releases only the cancelled pointer's slot and zeros that slot's output. */
  handlePointerCancel(pointerId: number): TouchSlot | null {
    if (pointerId === this.joystickPointerId) {
      this.joystickPointerId = null
      this.move = ZERO_MOVE
      return 'joystick'
    }
    if (pointerId === this.lookPointerId) {
      this.lookPointerId = null
      this.lookDx = 0
      this.lookDy = 0
      return 'look'
    }
    if (pointerId === this.attackPointerId) {
      this.attackPointerId = null
      return 'attack'
    }
    if (pointerId === this.secondaryPointerId) {
      this.secondaryPointerId = null
      this.secondaryCancelled = false
      return 'secondary'
    }
    if (pointerId === this.jumpPointerId) {
      this.jumpPointerId = null
      return 'jump'
    }
    return null
  }

  consumeLookDelta(): { dx: number; dy: number } {
    const result = { dx: this.lookDx, dy: this.lookDy }
    this.lookDx = 0
    this.lookDy = 0
    return result
  }

  reset(): void {
    this.joystickPointerId = null
    this.move = ZERO_MOVE
    this.lookPointerId = null
    this.lookDx = 0
    this.lookDy = 0
    this.attackPointerId = null
    this.secondaryPointerId = null
    this.secondaryCancelled = false
    this.jumpPointerId = null
  }

  snapshot(): TouchStateSnapshot {
    return {
      joystickPointerId: this.joystickPointerId,
      lookPointerId: this.lookPointerId,
      attackPointerId: this.attackPointerId,
      secondaryPointerId: this.secondaryPointerId,
      jumpPointerId: this.jumpPointerId,
      move: this.move,
      secondaryCancelled: this.secondaryCancelled,
      aiming: this.aiming,
    }
  }

  private slotForPointer(pointerId: number): TouchSlot | null {
    if (pointerId === this.joystickPointerId) return 'joystick'
    if (pointerId === this.lookPointerId) return 'look'
    if (pointerId === this.attackPointerId) return 'attack'
    if (pointerId === this.secondaryPointerId) return 'secondary'
    if (pointerId === this.jumpPointerId) return 'jump'
    return null
  }
}
