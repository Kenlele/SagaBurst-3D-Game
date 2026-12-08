import type { DuelArenaId } from './DuelArenaCatalog'
import { UNIT_PRESETS, type UnitLoadout, type UnitPresetId } from '../battle/UnitPresetCatalog'
import { getOrdinarySoldierHp, type OrdinarySoldierTier } from '../combat/OrdinarySoldierProfile'
import type { InitialPlayerLoadout } from '../rpg/InventoryManager'
import type { CharacterFaction } from '../world/CharacterVisuals'

export interface QuickDuelConfig {
  readonly playerFaction: CharacterFaction
  readonly arenaId: DuelArenaId
  readonly opponentTier: OrdinarySoldierTier
}

export interface QuickDuelPlayerInventorySpec {
  readonly playerVisualTier: OrdinarySoldierTier
  readonly initialLoadout: InitialPlayerLoadout
  readonly poolIds: readonly string[]
}

export interface QuickDuelOpponentSpec {
  readonly faction: CharacterFaction
  readonly tier: OrdinarySoldierTier
  readonly presetId: UnitPresetId
  readonly name: string
  readonly hp: number
  readonly loadout: UnitLoadout
}

export const DEFAULT_QUICK_DUEL_CONFIG: QuickDuelConfig = Object.freeze({
  playerFaction: 'viking',
  arenaId: 'roman-colosseum',
  opponentTier: 2,
})

const TIER_LABELS: Readonly<Record<OrdinarySoldierTier, string>> = {
  1: '新兵',
  2: '士兵',
  3: '老兵',
}

export function quickDuelOpponentFaction(playerFaction: CharacterFaction): CharacterFaction {
  return playerFaction === 'viking' ? 'roman' : 'viking'
}

/** Compact T3 pure-procedural foot kit (zero external weapon GLBs, zero mounts). */
export function quickDuelPlayerInventorySpec(faction: CharacterFaction): QuickDuelPlayerInventorySpec {
  if (faction === 'roman') {
    return {
      playerVisualTier: 3,
      initialLoadout: {
        meleeWeaponId: 'centurion_blade',
        rangedWeaponId: 'elven_runebow',
        shieldId: 'scutum_t3',
      },
      poolIds: [
        'centurion_blade',
        'runic_greatsword',
        'scutum_t3',
        'elven_runebow',
        'legionary_pilum',
      ],
    }
  }
  return {
    playerVisualTier: 3,
    initialLoadout: {
      meleeWeaponId: 'viking_axe_t3',
      rangedWeaponId: 'elven_runebow',
      shieldId: 'round_shield_t3',
    },
    poolIds: [
      'viking_axe_t3',
      'runic_greatsword',
      'round_shield_t3',
      'elven_runebow',
    ],
  }
}

/** Derives opposing-faction T1-T3 foot opponent loadout and HP from existing catalogs. */
export function quickDuelOpponentLoadout(
  opponentFaction: CharacterFaction,
  tier: OrdinarySoldierTier,
): QuickDuelOpponentSpec {
  const presetId: UnitPresetId = opponentFaction === 'viking' ? 'viking_berserker' : 'roman_heavy_infantry'
  const presetLoadout = UNIT_PRESETS[presetId].tierLoadouts[tier]
  const factionLabel = opponentFaction === 'viking' ? '維京' : '羅馬'
  return {
    faction: opponentFaction,
    tier,
    presetId,
    name: `${factionLabel}${TIER_LABELS[tier]} (T${tier})`,
    hp: getOrdinarySoldierHp(opponentFaction, tier),
    loadout: {
      ...presetLoadout,
      mountId: null,
    },
  }
}
