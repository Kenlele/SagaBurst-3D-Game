import './touch-controls.css'
import type { ViewportOrientationGuard } from '../platform/ViewportOrientationGuard'
import { TouchCombatAdapter, type TouchSecondaryMode } from './TouchCombatAdapter'
import { TOUCH_JOYSTICK_MAX_RADIUS_PX, type TouchSlot, TouchStateMachine } from './TouchStateMachine'

export interface TouchControlsOverlayCallbacks {
  readonly onBackpack: () => void
  readonly onPause: () => void
  readonly onUserGesture?: () => void
}

const SECONDARY_LABELS: Readonly<Record<TouchSecondaryMode, string>> = {
  shield: '🛡️ 舉盾',
  bow: '🏹 拉弓',
  pilum: '🔱 投擲',
  none: '',
}

const DEV_STICKY_POINTER_ID = -999

/**
 * Dual-thumb touch controls HUD (z-index: 950, strictly below #lock-overlay 1000 & #character-modal 1001).
 * Delegates all pointer tracking and combat button semantics to TouchStateMachine + TouchCombatAdapter.
 */
export class TouchControlsOverlay {
  private readonly root: HTMLDivElement
  private readonly joystickBase: HTMLDivElement
  private readonly joystickKnob: HTMLDivElement
  private readonly attackBtn: HTMLButtonElement
  private readonly secondaryBtn: HTMLButtonElement
  private readonly jumpBtn: HTMLButtonElement
  private readonly cancelHint: HTMLDivElement
  private readonly listeners = new AbortController()
  private readonly unsubscribeOrientation: (() => void) | null
  private visible = true
  private joystickOriginX = 96
  private joystickOriginY = 0
  private devStickyActive = false

  constructor(
    private readonly stateMachine: TouchStateMachine,
    private readonly adapter: TouchCombatAdapter,
    private readonly callbacks: TouchControlsOverlayCallbacks,
    orientationGuard?: ViewportOrientationGuard | null,
    parent: HTMLElement = document.body,
  ) {
    this.root = document.createElement('div')
    this.root.id = 'touch-controls-overlay'

    const joystickZone = document.createElement('div')
    joystickZone.className = 'touch-zone-joystick'
    this.joystickBase = document.createElement('div')
    this.joystickBase.className = 'touch-joystick-base'
    this.joystickKnob = document.createElement('div')
    this.joystickKnob.className = 'touch-joystick-knob'
    this.joystickBase.appendChild(this.joystickKnob)
    joystickZone.appendChild(this.joystickBase)

    const lookZone = document.createElement('div')
    lookZone.className = 'touch-zone-look'

    const utilityBar = document.createElement('div')
    utilityBar.className = 'touch-utility-bar'
    const backpackBtn = document.createElement('button')
    backpackBtn.type = 'button'
    backpackBtn.id = 'touch-btn-backpack'
    backpackBtn.className = 'touch-util-btn'
    backpackBtn.textContent = '🎒 背包'
    const pauseBtn = document.createElement('button')
    pauseBtn.type = 'button'
    pauseBtn.id = 'touch-btn-pause'
    pauseBtn.className = 'touch-util-btn'
    pauseBtn.textContent = '⏸ 暫停'
    utilityBar.append(backpackBtn, pauseBtn)

    const cluster = document.createElement('div')
    cluster.className = 'touch-combat-cluster'
    this.attackBtn = document.createElement('button')
    this.attackBtn.type = 'button'
    this.attackBtn.id = 'touch-btn-attack'
    this.attackBtn.className = 'touch-action-btn touch-btn-attack'
    this.attackBtn.textContent = '⚔️ 攻擊'

    this.secondaryBtn = document.createElement('button')
    this.secondaryBtn.type = 'button'
    this.secondaryBtn.id = 'touch-btn-secondary'
    this.secondaryBtn.className = 'touch-action-btn touch-btn-secondary'

    this.jumpBtn = document.createElement('button')
    this.jumpBtn.type = 'button'
    this.jumpBtn.id = 'touch-btn-jump'
    this.jumpBtn.className = 'touch-action-btn touch-btn-jump'
    this.jumpBtn.textContent = '跳躍'

    this.cancelHint = document.createElement('div')
    this.cancelHint.className = 'touch-cancel-hint'
    this.cancelHint.textContent = '←↑ 拖曳取消'

    cluster.append(this.cancelHint, this.jumpBtn, this.secondaryBtn, this.attackBtn)
    this.root.append(joystickZone, lookZone, utilityBar, cluster)
    parent.appendChild(this.root)

    this.positionDefaultJoystick()
    this.setSecondaryMode(this.adapter.getSecondaryMode())

    const signal = this.listeners.signal
    this.bindSlot(joystickZone, 'joystick', signal)
    this.bindSlot(lookZone, 'look', signal)
    this.bindSlot(this.attackBtn, 'attack', signal)
    this.bindSlot(this.secondaryBtn, 'secondary', signal)
    this.bindSlot(this.jumpBtn, 'jump', signal)

    backpackBtn.addEventListener('pointerdown', event => {
      event.preventDefault()
      event.stopPropagation()
      this.callbacks.onUserGesture?.()
      this.reset()
      this.callbacks.onBackpack()
    }, { signal })

    pauseBtn.addEventListener('pointerdown', event => {
      event.preventDefault()
      event.stopPropagation()
      this.callbacks.onUserGesture?.()
      this.reset()
      this.callbacks.onPause()
    }, { signal })

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.reset()
    }, { signal })
    window.addEventListener('blur', () => this.reset(), { signal })
    window.addEventListener('resize', () => {
      if (this.stateMachine.snapshot().joystickPointerId === null) {
        this.positionDefaultJoystick()
      }
    }, { signal })

    this.unsubscribeOrientation = orientationGuard
      ? orientationGuard.subscribe(blocked => {
          if (blocked) this.reset()
        })
      : null
  }

  setSecondaryMode(mode: TouchSecondaryMode): void {
    this.adapter.setSecondaryMode(mode)
    this.secondaryBtn.textContent = SECONDARY_LABELS[mode]
    this.secondaryBtn.classList.toggle('hidden', mode === 'none')
    this.syncVisuals()
  }

  setVisible(visible: boolean): void {
    if (visible === this.visible) return
    this.visible = visible
    this.root.classList.toggle('hidden', !visible)
    if (!visible) this.reset()
  }

  reset(): void {
    this.devStickyActive = false
    this.adapter.reset()
    this.positionDefaultJoystick()
    this.syncVisuals()
  }

  dispose(): void {
    this.reset()
    this.unsubscribeOrientation?.()
    this.listeners.abort()
    this.root.remove()
  }

  private bindSlot(element: HTMLElement, slot: TouchSlot, signal: AbortSignal): void {
    element.addEventListener('pointerdown', event => {
      if (!this.visible) return
      event.preventDefault()
      event.stopPropagation()
      this.callbacks.onUserGesture?.()

      // DEV-only single-mouse helper: Alt-click joystick locks a virtual first finger.
      if (import.meta.env.DEV && slot === 'joystick' && event.altKey) {
        if (this.devStickyActive) {
          this.adapter.handlePointerUp(DEV_STICKY_POINTER_ID, event.clientX, event.clientY)
          this.devStickyActive = false
          this.positionDefaultJoystick()
          this.syncVisuals()
          return
        }
        this.joystickOriginX = event.clientX
        this.joystickOriginY = event.clientY
        this.adapter.handlePointerDown('joystick', DEV_STICKY_POINTER_ID, event.clientX, event.clientY)
        this.adapter.handlePointerMove(DEV_STICKY_POINTER_ID, event.clientX, event.clientY - TOUCH_JOYSTICK_MAX_RADIUS_PX)
        this.devStickyActive = true
        this.updateJoystickVisual(event.clientX, event.clientY - TOUCH_JOYSTICK_MAX_RADIUS_PX)
        this.syncVisuals()
        return
      }

      if (slot === 'joystick' && this.devStickyActive) {
        this.adapter.handlePointerUp(DEV_STICKY_POINTER_ID, this.joystickOriginX, this.joystickOriginY)
        this.devStickyActive = false
      }

      const accepted = this.adapter.handlePointerDown(slot, event.pointerId, event.clientX, event.clientY)
      if (!accepted) return
      try {
        element.setPointerCapture?.(event.pointerId)
      } catch {
        // Ignore capture failure on synthetic or already-ended pointers.
      }
      if (slot === 'joystick') {
        this.joystickOriginX = event.clientX
        this.joystickOriginY = event.clientY
        this.updateJoystickVisual(event.clientX, event.clientY)
      }
      this.syncVisuals()
    }, { signal })

    element.addEventListener('pointermove', event => {
      if (!this.visible) return
      event.preventDefault()
      this.adapter.handlePointerMove(event.pointerId, event.clientX, event.clientY)
      if (slot === 'joystick' && this.stateMachine.snapshot().joystickPointerId === event.pointerId) {
        this.updateJoystickVisual(event.clientX, event.clientY)
      }
      this.syncVisuals()
    }, { signal })

    const endPointer = (event: PointerEvent, cancelled: boolean): void => {
      if (cancelled) {
        this.adapter.handlePointerCancel(event.pointerId)
      } else {
        this.adapter.handlePointerUp(event.pointerId, event.clientX, event.clientY)
      }
      if (slot === 'joystick' && this.stateMachine.snapshot().joystickPointerId === null) {
        this.positionDefaultJoystick()
      }
      this.syncVisuals()
    }

    element.addEventListener('pointerup', event => endPointer(event, false), { signal })
    element.addEventListener('pointercancel', event => endPointer(event, true), { signal })
    element.addEventListener('lostpointercapture', event => endPointer(event, true), { signal })
  }

  private positionDefaultJoystick(): void {
    const height = window.visualViewport?.height ?? window.innerHeight
    this.joystickOriginX = 96
    this.joystickOriginY = Math.max(120, height - 104)
    this.joystickBase.style.left = `${this.joystickOriginX}px`
    this.joystickBase.style.top = `${this.joystickOriginY}px`
    this.joystickKnob.style.transform = 'translate(0px, 0px)'
  }

  private updateJoystickVisual(clientX: number, clientY: number): void {
    this.joystickBase.style.left = `${this.joystickOriginX}px`
    this.joystickBase.style.top = `${this.joystickOriginY}px`
    const dx = clientX - this.joystickOriginX
    const dy = clientY - this.joystickOriginY
    const dist = Math.hypot(dx, dy)
    const clamped = Math.min(dist, TOUCH_JOYSTICK_MAX_RADIUS_PX)
    const scale = dist > 0 ? clamped / dist : 0
    this.joystickKnob.style.transform = `translate(${(dx * scale).toFixed(1)}px, ${(dy * scale).toFixed(1)}px)`
  }

  private syncVisuals(): void {
    const snap = this.stateMachine.snapshot()
    const mode = this.adapter.getSecondaryMode()
    const secondaryHeld = snap.secondaryPointerId !== null

    this.joystickBase.classList.toggle('active', snap.joystickPointerId !== null)
    this.joystickBase.classList.toggle('sprinting', snap.move.sprint)
    this.attackBtn.classList.toggle('pressed', snap.attackPointerId !== null)
    this.jumpBtn.classList.toggle('pressed', snap.jumpPointerId !== null)
    this.secondaryBtn.classList.toggle('pressed', secondaryHeld && !snap.secondaryCancelled)
    this.secondaryBtn.classList.toggle('cancelled', secondaryHeld && snap.secondaryCancelled)

    const showCancel = secondaryHeld && (mode === 'bow' || mode === 'pilum')
    this.cancelHint.classList.toggle('visible', showCancel)
    this.cancelHint.classList.toggle('active', showCancel && snap.secondaryCancelled)
  }
}
