import { describe, expect, it } from 'vitest'
import {
  createPvpDuelConfig,
  isShieldBlockingIncomingHit,
  parsePvpDuelConfig,
  parsePvpFire,
  parsePvpHit,
  parsePvpHitAck,
  parsePvpPeerState,
  PVP_DEFAULT_MAX_HP,
} from '../../src/coop/PvpProtocol'

describe('1v1 PvP duel wire protocol', () => {
  it('validates duel config, peer state, fire, hit, and hit-ack payloads and rejects malformed frames', () => {
    const config = createPvpDuelConfig('roman-colosseum', 'viking', 'roman', 2, 'match-42')
    expect(parsePvpDuelConfig(config)).toEqual({
      arenaId: 'roman-colosseum',
      hostFaction: 'viking',
      guestFaction: 'roman',
      matchId: 'match-42',
      round: 2,
      maxHp: PVP_DEFAULT_MAX_HP,
    })
    expect(parsePvpDuelConfig({ ...config, arenaId: 'unknown-arena' })).toBeNull()
    expect(parsePvpDuelConfig({ ...config, maxHp: 99999 })).toBeNull()

    const state = parsePvpPeerState({
      matchId: 'match-42',
      round: 2,
      seq: 11,
      x: 3.5,
      y: 0,
      z: -4.2,
      yaw: 1.2,
      speed: 4.5,
      action: 'swordSlash',
      ranged: false,
      shieldRaised: true,
      sprinting: false,
      draw: 0,
      meleeStowed: false,
      shieldStowed: false,
      hp: 150,
      maxHp: 200,
      dead: false,
      faction: 'roman',
      melee: 'centurion_blade',
      rangedId: 'elven_runebow',
      shield: 'scutum_t3',
    })
    expect(state?.action).toBe('swordSlash')
    expect(state?.shieldRaised).toBe(true)
    expect(parsePvpPeerState({ matchId: 'match-42', faction: 'orc', x: 0, y: 0, z: 0, yaw: 0, hp: 1, maxHp: 1 })).toBeNull()

    expect(parsePvpFire({
      matchId: 'match-42', round: 2, ox: 0, oy: 1.5, oz: 0, dx: 0, dy: 0, dz: 1, speed: 45, damage: 28, kind: 'arrow', visualKind: 'arrow',
    })?.speed).toBe(45)
    expect(parsePvpFire({ matchId: 'match-42', ox: NaN })).toBeNull()

    const hit = parsePvpHit({
      matchId: 'match-42', round: 2, hitId: 7, amount: 34, method: 'melee', weaponId: 'viking_axe_t3', weaponImpact: 8, contactKind: 'body', attackerX: 1, attackerZ: 5,
    })
    expect(hit).toEqual({
      matchId: 'match-42', round: 2, hitId: 7, amount: 34, method: 'melee', weaponId: 'viking_axe_t3', weaponImpact: 8, attackSource: 'weapon', contactKind: 'body', attackerX: 1, attackerZ: 5,
    })
    expect(parsePvpHit({ matchId: 'match-42', round: 2, hitId: 7, amount: 0, method: 'melee', weaponId: 'x' })).toBeNull()

    expect(parsePvpHitAck({ matchId: 'match-42', round: 2, hitId: 7, appliedDamage: 12, blockedImpact: 8, hp: 188, maxHp: 200, dead: false })).toEqual({
      matchId: 'match-42', round: 2, hitId: 7, appliedDamage: 12, blockedImpact: 8, hp: 188, maxHp: 200, dead: false,
    })
  })

  it('blocks frontal incoming hits only when the defender shield is active and raised', () => {
    // Defender at (0, 0) facing +Z (yaw = 0): attacker directly in front at (0, 5) is blocked.
    expect(isShieldBlockingIncomingHit(0, 0, 0, 0, 5, true, true, 'body')).toBe(true)
    // Attacker directly behind at (0, -5) bypasses a raised frontal shield.
    expect(isShieldBlockingIncomingHit(0, 0, 0, 0, -5, true, true, 'body')).toBe(false)
    // Lowered or broken shield never blocks even if attacker reported shield contact.
    expect(isShieldBlockingIncomingHit(0, 0, 0, 0, 5, true, false, 'shield')).toBe(false)
    expect(isShieldBlockingIncomingHit(0, 0, 0, 0, 5, false, true, 'shield')).toBe(false)
  })
})
