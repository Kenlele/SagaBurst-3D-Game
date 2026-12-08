import { describe, expect, it } from 'vitest'
import {
  DEFAULT_QUICK_DUEL_CONFIG,
  quickDuelOpponentFaction,
  quickDuelOpponentLoadout,
  quickDuelPlayerInventorySpec,
} from '../../src/arena/QuickDuelConfig'
import { ARMORS } from '../../src/rpg/ArmorDatabase'
import { WEAPONS } from '../../src/rpg/WeaponDatabase'
import { BYZANTINE_EQUIPMENT_ASSETS, HIGH_TIER_WEAPON_ASSETS } from '../../src/world/HighTierEquipment'

const EXTERNAL_GLB_IDS = new Set([
  ...Object.keys(HIGH_TIER_WEAPON_ASSETS),
  ...Object.keys(BYZANTINE_EQUIPMENT_ASSETS),
])

describe('QuickDuelConfig', () => {
  it('provides compact pure-procedural T3 foot loadouts with zero external weapon GLBs for both factions', () => {
    const defaultOpponent = quickDuelOpponentLoadout(
      quickDuelOpponentFaction(DEFAULT_QUICK_DUEL_CONFIG.playerFaction),
      DEFAULT_QUICK_DUEL_CONFIG.opponentTier,
    )
    expect(defaultOpponent.faction).not.toBe(DEFAULT_QUICK_DUEL_CONFIG.playerFaction)

    for (const faction of ['viking', 'roman'] as const) {
      const spec = quickDuelPlayerInventorySpec(faction)
      expect(spec.playerVisualTier).toBe(3)
      expect(spec.initialLoadout.meleeWeaponId).toBeTruthy()
      expect(spec.initialLoadout.shieldId).toBeTruthy()
      expect(spec.poolIds).toContain(spec.initialLoadout.meleeWeaponId)
      expect(spec.poolIds).toContain(spec.initialLoadout.shieldId)

      for (const id of spec.poolIds) {
        const entry = WEAPONS[id] ?? ARMORS[id]
        expect(entry).toBeDefined()
        expect(entry.tier).toBeLessThanOrEqual(3)
        expect(EXTERNAL_GLB_IDS.has(id)).toBe(false)
      }
    }

    expect(quickDuelPlayerInventorySpec('roman').poolIds).toContain('legionary_pilum')
    expect(quickDuelPlayerInventorySpec('viking').poolIds).toContain('elven_runebow')
  })

  it('derives foot-only T1-T3 opponent loadouts and HP for the opposing faction', () => {
    expect(quickDuelOpponentFaction('viking')).toBe('roman')
    expect(quickDuelOpponentFaction('roman')).toBe('viking')

    for (const faction of ['viking', 'roman'] as const) {
      for (const tier of [1, 2, 3] as const) {
        const opponent = quickDuelOpponentLoadout(faction, tier)
        expect(opponent.faction).toBe(faction)
        expect(opponent.tier).toBe(tier)
        expect(opponent.loadout.mountId).toBeNull()
        expect(opponent.hp).toBeGreaterThan(0)

        for (const id of [opponent.loadout.meleeWeaponId, opponent.loadout.rangedWeaponId, opponent.loadout.shieldId]) {
          if (!id) continue
          const entry = WEAPONS[id] ?? ARMORS[id]
          expect(entry).toBeDefined()
          expect(entry.tier).toBeLessThanOrEqual(3)
          expect(EXTERNAL_GLB_IDS.has(id)).toBe(false)
        }
      }
    }
  })
})
