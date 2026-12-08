import type { InputControlSession } from '../input/InputControlSession'
import type { PlayerInput } from '../player/PlayerInput'
import type { InventoryManager } from '../rpg/InventoryManager'
import type { SkillManager } from '../rpg/SkillManager'
import { EquipmentUI, type EquipmentMountAdapter } from '../ui/EquipmentUI'

export interface ArenaEquipmentMenuOptions {
  readonly session?: InputControlSession
  readonly onEquipChanged?: () => void
  readonly onVisibilityChange?: (visible: boolean) => void
}

/** Owns modal input; the combat host freezes its whole simulation while visible. */
export class ArenaEquipmentMenu {
  private readonly ui: EquipmentUI
  private readonly listeners = new AbortController()

  constructor(
    private readonly input: PlayerInput,
    private readonly skills: SkillManager,
    private readonly inventory: InventoryManager,
    private readonly canvas: HTMLCanvasElement,
    private readonly canOpen: () => boolean,
    private readonly mounts?: EquipmentMountAdapter,
    private readonly options?: ArenaEquipmentMenuOptions,
  ) {
    this.ui = new EquipmentUI(() => this.closeAndResume())
    const signal = this.listeners.signal
    window.addEventListener('keydown', event => {
      if (event.code === 'Tab' || event.code === 'KeyI' || this.visible && event.code === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (event.repeat) return
        if (this.visible) {
          this.closeAndResume()
        } else {
          this.open()
        }
      } else if (this.visible && !(event.target as Element | null)?.closest?.('#character-modal')) {
        event.stopImmediatePropagation()
      }
    }, { capture: true, signal })
    for (const type of ['mousedown', 'mouseup', 'wheel', 'mousemove'] as const) {
      window.addEventListener(type, event => {
        if (!this.visible) return
        event.stopImmediatePropagation()
        this.input.clear()
      }, { capture: true, passive: false, signal })
    }
    for (const type of ['pointerdown', 'touchstart'] as const) {
      window.addEventListener(type, event => {
        if (!this.visible) return
        if ((event.target as Element | null)?.closest?.('#character-modal')) return
        event.preventDefault()
        event.stopPropagation()
        this.input.clear()
      }, { capture: true, passive: false, signal })
    }
  }

  get visible(): boolean { return this.ui.visible }

  open(): void {
    if (this.visible || !this.canOpen()) return
    this.input.clear()
    if (this.options?.session) {
      this.options.session.release('equipment')
    } else {
      document.exitPointerLock?.()
    }
    this.ui.open(
      this.skills,
      this.inventory,
      () => {
        this.input.clear()
        this.options?.onEquipChanged?.()
      },
      this.mounts,
    )
    this.options?.onVisibilityChange?.(true)
  }

  toggle(): void {
    if (this.visible) this.closeAndResume()
    else this.open()
  }

  private closeAndResume(): void {
    if (!this.visible) return
    this.close()
    const session = this.options?.session
    if (session) {
      if (!session.requiresPointerLock || !location.search.includes('nolock')) {
        session.acquire(this.canvas)
      }
    } else if (!location.search.includes('nolock')) {
      this.input.requestPointerLock(this.canvas)
    }
  }

  close(): void {
    const wasVisible = this.visible
    this.ui.close()
    this.input.clear()
    if (wasVisible) this.options?.onVisibilityChange?.(false)
  }

  dispose(): void { this.close(); this.listeners.abort() }
}
