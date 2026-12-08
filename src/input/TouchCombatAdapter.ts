import type { PlayerInput } from '../player/PlayerInput'
import type { InventoryManager } from '../rpg/InventoryManager'
import type { TouchSlot, TouchStateMachine } from './TouchStateMachine'

export type TouchSecondaryMode = 'shield' | 'bow' | 'pilum' | 'none'

export type TouchVirtualInputSink = Pick<
  PlayerInput,
  | 'setVirtualMove'
  | 'addVirtualLookDelta'
  | 'setVirtualLeftButton'
  | 'triggerVirtualLeftClick'
  | 'triggerVirtualLeftRelease'
  | 'setVirtualRightButton'
  | 'setVirtualJump'
>

export type TouchInventorySnapshot = Pick<
  InventoryManager,
  'shieldEnabled' | 'equippedShield' | 'rangedEnabled' | 'selectedRanged'
>

/**
 * Mirrors Player.ts:930, 950, 961 so HUD button state never desyncs after unequipShield().
 */
export function resolveSecondaryMode(inv: TouchInventorySnapshot): TouchSecondaryMode {
  if (inv.shieldEnabled && inv.equippedShield) return 'shield'
  if (inv.rangedEnabled && inv.selectedRanged) {
    return inv.selectedRanged.animationKind === 'pilum' ? 'pilum' : 'bow'
  }
  return 'none'
}

/**
 * Translates multi-touch state machine events into PlayerInput virtual channels.
 * `tick()` MUST run AFTER `Player.update()` each frame so bow/pilum release edges
 * are consumed while `virtualRightButton` is still held true.
 */
export class TouchCombatAdapter {
  private secondaryMode: TouchSecondaryMode = 'none'
  private pendingReleaseRightFrames = 0

  constructor(
    private readonly stateMachine: TouchStateMachine,
    private readonly sink: TouchVirtualInputSink,
  ) {}

  getSecondaryMode(): TouchSecondaryMode {
    return this.secondaryMode
  }

  setSecondaryMode(mode: TouchSecondaryMode): void {
    if (mode === this.secondaryMode) return
    if (this.stateMachine.snapshot().secondaryPointerId !== null || this.pendingReleaseRightFrames > 0) {
      this.sink.setVirtualLeftButton(false)
      this.sink.setVirtualRightButton(false)
      this.pendingReleaseRightFrames = 0
    }
    this.secondaryMode = mode
  }

  handlePointerDown(slot: TouchSlot, pointerId: number, x: number, y: number): boolean {
    if (slot === 'secondary' && this.secondaryMode === 'none') return false
    const accepted = this.stateMachine.handlePointerDown(slot, pointerId, x, y)
    if (!accepted) return false

    switch (slot) {
      case 'joystick':
        this.syncMove()
        break
      case 'attack': {
        const drawingRanged = this.stateMachine.snapshot().secondaryPointerId !== null
          && (this.secondaryMode === 'bow' || this.secondaryMode === 'pilum')
        if (!drawingRanged) {
          this.sink.triggerVirtualLeftClick()
        }
        break
      }
      case 'jump':
        this.sink.setVirtualJump(true)
        break
      case 'secondary':
        this.pendingReleaseRightFrames = 0
        if (this.secondaryMode === 'shield' || this.secondaryMode === 'pilum') {
          this.sink.setVirtualRightButton(true)
        } else if (this.secondaryMode === 'bow') {
          this.sink.setVirtualRightButton(true)
          this.sink.setVirtualLeftButton(true)
        }
        break
      case 'look':
        break
    }
    return true
  }

  handlePointerMove(pointerId: number, x: number, y: number): void {
    const slot = this.stateMachine.handlePointerMove(pointerId, x, y)
    if (slot === 'joystick') this.syncMove()
    this.flushLookDelta()
  }

  handlePointerUp(pointerId: number, x: number, y: number): void {
    const { slot, cancelled } = this.stateMachine.handlePointerUp(pointerId, x, y)
    this.flushLookDelta()
    switch (slot) {
      case 'joystick':
        this.sink.setVirtualMove(0, 0, false)
        break
      case 'jump':
        this.sink.setVirtualJump(false)
        break
      case 'secondary':
        if (this.secondaryMode === 'shield') {
          this.sink.setVirtualRightButton(false)
        } else if (this.secondaryMode === 'bow') {
          this.sink.setVirtualLeftButton(false)
          if (cancelled) {
            this.sink.setVirtualRightButton(false)
            this.pendingReleaseRightFrames = 0
          } else {
            this.sink.triggerVirtualLeftRelease()
            this.pendingReleaseRightFrames = 1
          }
        } else if (this.secondaryMode === 'pilum') {
          if (cancelled) {
            this.sink.setVirtualRightButton(false)
            this.pendingReleaseRightFrames = 0
          } else {
            this.sink.triggerVirtualLeftClick()
            this.pendingReleaseRightFrames = 1
          }
        }
        break
      default:
        break
    }
  }

  handlePointerCancel(pointerId: number): void {
    const slot = this.stateMachine.handlePointerCancel(pointerId)
    switch (slot) {
      case 'joystick':
        this.sink.setVirtualMove(0, 0, false)
        break
      case 'jump':
        this.sink.setVirtualJump(false)
        break
      case 'secondary':
        this.sink.setVirtualLeftButton(false)
        this.sink.setVirtualRightButton(false)
        this.pendingReleaseRightFrames = 0
        break
      default:
        break
    }
  }

  /** Run AFTER `Player.update()` so the release frame sees `isRightMouseDown === true`. */
  tick(): void {
    if (this.pendingReleaseRightFrames > 0) {
      this.pendingReleaseRightFrames--
      if (this.pendingReleaseRightFrames === 0) {
        this.sink.setVirtualRightButton(false)
      }
    }
  }

  reset(): void {
    this.stateMachine.reset()
    this.pendingReleaseRightFrames = 0
    this.sink.setVirtualMove(0, 0, false)
    this.sink.setVirtualLeftButton(false)
    this.sink.setVirtualRightButton(false)
    this.sink.setVirtualJump(false)
  }

  private syncMove(): void {
    const { x, y, sprint } = this.stateMachine.snapshot().move
    this.sink.setVirtualMove(x, y, sprint)
  }

  private flushLookDelta(): void {
    const { dx, dy } = this.stateMachine.consumeLookDelta()
    if (dx !== 0 || dy !== 0) {
      this.sink.addVirtualLookDelta(dx, dy)
    }
  }
}
