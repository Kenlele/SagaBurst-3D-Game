import { describe, expect, it } from 'vitest'
import {
  TOUCH_AIM_LOOK_SCALE,
  TOUCH_LOOK_SCALE,
  TouchStateMachine,
} from '../../src/input/TouchStateMachine'
import {
  resolveSecondaryMode,
  TouchCombatAdapter,
  type TouchVirtualInputSink,
} from '../../src/input/TouchCombatAdapter'
import { ARMORS } from '../../src/rpg/ArmorDatabase'
import { WEAPONS } from '../../src/rpg/WeaponDatabase'

function createSink() {
  let move: Readonly<{ x: number; y: number; sprint: boolean }> | null = null
  let lookDx = 0
  let lookDy = 0
  let leftDown = false
  let leftClicks = 0
  let leftReleases = 0
  let rightDown = false
  let jumpDown = false

  const sink: TouchVirtualInputSink = {
    setVirtualMove(x, y, sprint) {
      move = x === 0 && y === 0 ? null : { x, y, sprint }
    },
    addVirtualLookDelta(dx, dy) {
      lookDx += dx
      lookDy += dy
    },
    setVirtualLeftButton(down) {
      leftDown = down
    },
    triggerVirtualLeftClick() {
      leftClicks++
    },
    triggerVirtualLeftRelease() {
      leftReleases++
    },
    setVirtualRightButton(down) {
      rightDown = down
    },
    setVirtualJump(down) {
      jumpDown = down
    },
  }

  return {
    sink,
    read: () => ({ move, lookDx, lookDy, leftDown, leftClicks, leftReleases, rightDown, jumpDown }),
  }
}

describe('TouchStateMachine & TouchCombatAdapter', () => {
  it('isolates multi-touch pointerIds, enforces joystick deadzone/sprint, and switches look scale when aiming', () => {
    const sm = new TouchStateMachine()
    sm.handlePointerDown('joystick', 1, 100, 300)
    sm.handlePointerMove(1, 100, 294) // 6px / 56px < 0.15 deadzone
    expect(sm.snapshot().move).toEqual({ x: 0, y: 0, sprint: false })

    sm.handlePointerMove(1, 100, 244) // full forward push (56px up -> y = +1)
    expect(sm.snapshot().move.y).toBeCloseTo(1, 5)
    expect(sm.snapshot().move.sprint).toBe(true)

    // Second finger drags camera without stealing joystick
    sm.handlePointerDown('look', 2, 500, 200)
    sm.handlePointerMove(2, 510, 195)
    expect(sm.consumeLookDelta()).toEqual({ dx: 10 * TOUCH_LOOK_SCALE, dy: -5 * TOUCH_LOOK_SCALE })
    expect(sm.snapshot().move.sprint).toBe(true)

    sm.setAiming(true)
    sm.handlePointerMove(2, 520, 195)
    expect(sm.consumeLookDelta()).toEqual({ dx: 10 * TOUCH_AIM_LOOK_SCALE, dy: 0 })

    // Single-pointer cancel clears only look pointer, preserving active joystick
    sm.handlePointerCancel(2)
    expect(sm.snapshot().lookPointerId).toBeNull()
    expect(sm.snapshot().move.sprint).toBe(true)

    // Global reset clears all slots
    sm.reset()
    expect(sm.snapshot().move).toEqual({ x: 0, y: 0, sprint: false })
    expect(sm.snapshot().joystickPointerId).toBeNull()
  })

  it('derives secondary mode strictly from InventoryManager shieldEnabled and rangedEnabled flags', () => {
    expect(resolveSecondaryMode({
      shieldEnabled: true,
      equippedShield: ARMORS.round_shield_t3,
      rangedEnabled: false,
      selectedRanged: WEAPONS.elven_runebow,
    })).toBe('shield')

    // After unequipShield(), rangedEnabled remains false so HUD must not show bow
    expect(resolveSecondaryMode({
      shieldEnabled: false,
      equippedShield: null,
      rangedEnabled: false,
      selectedRanged: WEAPONS.elven_runebow,
    })).toBe('none')

    expect(resolveSecondaryMode({
      shieldEnabled: false,
      equippedShield: null,
      rangedEnabled: true,
      selectedRanged: WEAPONS.elven_runebow,
    })).toBe('bow')

    expect(resolveSecondaryMode({
      shieldEnabled: false,
      equippedShield: null,
      rangedEnabled: true,
      selectedRanged: WEAPONS.legionary_pilum,
    })).toBe('pilum')
  })

  it('keeps virtualRightButton active for the bow release frame and clears it on post-player tick()', () => {
    const { sink, read } = createSink()
    const sm = new TouchStateMachine()
    const adapter = new TouchCombatAdapter(sm, sink)
    adapter.setSecondaryMode('bow')

    adapter.handlePointerDown('secondary', 10, 600, 300)
    expect(read().rightDown).toBe(true)
    expect(read().leftDown).toBe(true)

    // Attack button pressed during bow draw must not clobber draw state
    adapter.handlePointerDown('attack', 11, 550, 320)
    expect(read().leftClicks).toBe(0)

    // Release outside cancel zone: release edge fires while rightDown stays true for Player.update()
    adapter.handlePointerUp(10, 600, 300)
    expect(read().leftDown).toBe(false)
    expect(read().leftReleases).toBe(1)
    expect(read().rightDown).toBe(true)

    // Post-player tick releases virtualRightButton
    adapter.tick()
    expect(read().rightDown).toBe(false)

    // Fresh draw before tick clears pending release so new draw is not cancelled
    adapter.handlePointerDown('secondary', 12, 600, 300)
    adapter.handlePointerUp(12, 600, 300)
    adapter.handlePointerDown('secondary', 13, 600, 300)
    adapter.tick()
    expect(read().rightDown).toBe(true)
    expect(read().leftDown).toBe(true)
  })

  it('aborts bow and pilum without firing when released inside cancel zone and supports pilum throw', () => {
    const { sink, read } = createSink()
    const sm = new TouchStateMachine()
    const adapter = new TouchCombatAdapter(sm, sink)

    adapter.setSecondaryMode('bow')
    adapter.handlePointerDown('secondary', 20, 600, 300)
    adapter.handlePointerMove(20, 540, 300) // dx = -60 <= -48 cancel zone
    expect(sm.snapshot().secondaryCancelled).toBe(true)
    expect(read().lookDx).toBe(0) // look suppressed inside cancel zone
    adapter.handlePointerUp(20, 540, 300)
    expect(read().leftReleases).toBe(0)
    expect(read().rightDown).toBe(false)
    expect(read().leftDown).toBe(false)

    // Pilum cancel
    adapter.setSecondaryMode('pilum')
    adapter.handlePointerDown('secondary', 21, 600, 300)
    adapter.handlePointerMove(21, 600, 240) // dy = -60 <= -48 cancel zone
    adapter.handlePointerUp(21, 600, 240)
    expect(read().leftClicks).toBe(0)
    expect(read().rightDown).toBe(false)

    // Pilum valid throw: leftClick fires while rightDown stays true until post-player tick()
    adapter.handlePointerDown('secondary', 22, 600, 300)
    adapter.handlePointerUp(22, 600, 300)
    expect(read().leftClicks).toBe(1)
    expect(read().rightDown).toBe(true)
    adapter.tick()
    expect(read().rightDown).toBe(false)
  })
})
