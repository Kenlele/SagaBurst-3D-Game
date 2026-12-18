/**
 * Wire protocol and pure combat/validation helpers for Online & LAN 1v1 PvP Duels.
 *
 * Host and Guest exchange JSON control frames over the existing CoopSession relay
 * (Cloudflare Workers Durable Objects or LAN hub). Each player simulates its own
 * Player locally and renders the opponent via NPC.updateCoopPuppet at 20 Hz with
 * smooth client-side interpolation. Hits are detected by the attacker and resolved
 * authoritatively by the defender (so live shield raising and durability work fairly).
 */
import { parseDuelArenaId, type DuelArenaId } from '../arena/DuelArenaCatalog'
import type { CombatDamageMethod } from '../combat/CombatAttribution'
import type { ProjectileVisualKind } from '../world/ArrowProjectile'
import type { CombatAction } from '../world/CharacterCombatAnimator'
import type { CharacterFaction } from '../world/CharacterVisuals'
import { COOP_ACTIONS } from './CoopProtocol'

export const PVP_SYNC_HZ = 20
export const PVP_DEFAULT_MAX_HP = 200
export const PVP_COUNTDOWN_SECONDS = 3
export const PVP_SHIELD_BLOCK_COS = 0.25

export interface PvpDuelConfig {
  readonly arenaId: DuelArenaId
  readonly hostFaction: CharacterFaction
  readonly guestFaction: CharacterFaction
  readonly matchId: string
  readonly round: number
  readonly maxHp: number
}

export interface PvpPeerStateFrame {
  readonly matchId: string
  readonly round: number
  readonly seq: number
  readonly x: number
  readonly y: number
  readonly z: number
  readonly yaw: number
  readonly speed: number
  readonly action: CombatAction
  readonly ranged: boolean
  readonly shieldRaised: boolean
  readonly sprinting: boolean
  readonly draw: number
  readonly meleeStowed: boolean
  readonly shieldStowed: boolean
  readonly hp: number
  readonly maxHp: number
  readonly dead: boolean
  readonly faction: CharacterFaction
  readonly melee: string | null
  readonly rangedId: string | null
  readonly shield: string | null
}

export interface PvpFirePayload {
  readonly matchId: string
  readonly round: number
  readonly ox: number
  readonly oy: number
  readonly oz: number
  readonly dx: number
  readonly dy: number
  readonly dz: number
  readonly speed: number
  readonly damage: number
  readonly kind: 'arrow' | 'pilum'
  readonly visualKind: ProjectileVisualKind
}

export interface PvpHitPayload {
  readonly matchId: string
  readonly round: number
  readonly hitId: number
  readonly amount: number
  readonly method: CombatDamageMethod
  readonly weaponId: string
  readonly weaponImpact?: number
  readonly attackSource?: 'weapon' | 'unarmed'
  readonly contactKind: 'body' | 'shield'
  readonly attackerX: number
  readonly attackerZ: number
}

export interface PvpHitAckPayload {
  readonly matchId: string
  readonly round: number
  readonly hitId: number
  readonly appliedDamage: number
  readonly blockedImpact: number
  readonly hp: number
  readonly maxHp: number
  readonly dead: boolean
}

const VALID_ACTIONS: ReadonlySet<string> = new Set(COOP_ACTIONS)

function parseFaction(value: unknown): CharacterFaction | null {
  return value === 'viking' || value === 'roman' ? value : null
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function optionalId(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 ? value : null
}

export function createPvpDuelConfig(
  arenaId: DuelArenaId,
  hostFaction: CharacterFaction,
  guestFaction: CharacterFaction = hostFaction === 'viking' ? 'roman' : 'viking',
  round = 1,
  matchId = `pvp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
): PvpDuelConfig {
  return {
    arenaId,
    hostFaction,
    guestFaction,
    matchId,
    round: Math.max(1, Math.round(round)),
    maxHp: PVP_DEFAULT_MAX_HP,
  }
}

export function parsePvpDuelConfig(raw: unknown): PvpDuelConfig | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const arenaId = parseDuelArenaId(r.arenaId)
  const hostFaction = parseFaction(r.hostFaction)
  const guestFaction = parseFaction(r.guestFaction)
  if (!arenaId || !hostFaction || !guestFaction) return null
  if (typeof r.matchId !== 'string' || r.matchId.length < 2 || r.matchId.length > 64) return null
  const round = Math.round(finiteNumber(r.round, 0))
  const maxHp = Math.round(finiteNumber(r.maxHp, PVP_DEFAULT_MAX_HP))
  if (round < 1 || maxHp < 50 || maxHp > 2000) return null
  return { arenaId, hostFaction, guestFaction, matchId: r.matchId, round, maxHp }
}

export function parsePvpPeerState(raw: unknown): PvpPeerStateFrame | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const faction = parseFaction(r.faction)
  if (!faction || typeof r.matchId !== 'string') return null
  if (![r.x, r.y, r.z, r.yaw, r.hp, r.maxHp].every(v => typeof v === 'number' && Number.isFinite(v))) return null
  const action: CombatAction = typeof r.action === 'string' && VALID_ACTIONS.has(r.action)
    ? r.action as CombatAction
    : 'idle'
  return {
    matchId: r.matchId,
    round: Math.max(1, Math.round(finiteNumber(r.round, 1))),
    seq: Math.max(0, Math.round(finiteNumber(r.seq, 0))),
    x: r.x as number,
    y: r.y as number,
    z: r.z as number,
    yaw: r.yaw as number,
    speed: Math.max(0, Math.min(30, finiteNumber(r.speed, 0))),
    action,
    ranged: r.ranged === true,
    shieldRaised: r.shieldRaised === true,
    sprinting: r.sprinting === true,
    draw: Math.max(0, Math.min(1, finiteNumber(r.draw, 0))),
    meleeStowed: r.meleeStowed === true,
    shieldStowed: r.shieldStowed === true,
    hp: Math.max(0, r.hp as number),
    maxHp: Math.max(1, r.maxHp as number),
    dead: r.dead === true,
    faction,
    melee: optionalId(r.melee),
    rangedId: optionalId(r.rangedId),
    shield: optionalId(r.shield),
  }
}

export function parsePvpFire(raw: unknown): PvpFirePayload | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.matchId !== 'string') return null
  if (![r.ox, r.oy, r.oz, r.dx, r.dy, r.dz, r.speed, r.damage].every(v => typeof v === 'number' && Number.isFinite(v))) return null
  const kind = r.kind === 'pilum' ? 'pilum' : 'arrow'
  const visualKind: ProjectileVisualKind = r.visualKind === 'pilum' ? 'pilum' : 'arrow'
  return {
    matchId: r.matchId,
    round: Math.max(1, Math.round(finiteNumber(r.round, 1))),
    ox: r.ox as number,
    oy: r.oy as number,
    oz: r.oz as number,
    dx: r.dx as number,
    dy: r.dy as number,
    dz: r.dz as number,
    speed: Math.max(1, Math.min(200, r.speed as number)),
    damage: Math.max(0, Math.min(300, r.damage as number)),
    kind,
    visualKind,
  }
}

export function parsePvpHit(raw: unknown): PvpHitPayload | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.matchId !== 'string') return null
  if (r.method !== 'melee' && r.method !== 'projectile') return null
  const hitId = Math.round(finiteNumber(r.hitId, -1))
  const amount = finiteNumber(r.amount, 0)
  if (hitId < 0 || amount <= 0 || amount > 300) return null
  const weaponId = typeof r.weaponId === 'string' && r.weaponId.length > 0 ? r.weaponId.slice(0, 64) : 'unarmed'
  const weaponImpact = typeof r.weaponImpact === 'number' && Number.isFinite(r.weaponImpact) && r.weaponImpact > 0
    ? Math.min(300, r.weaponImpact)
    : undefined
  return {
    matchId: r.matchId,
    round: Math.max(1, Math.round(finiteNumber(r.round, 1))),
    hitId,
    amount,
    method: r.method,
    weaponId,
    ...(weaponImpact !== undefined ? { weaponImpact } : {}),
    attackSource: r.attackSource === 'unarmed' ? 'unarmed' : 'weapon',
    contactKind: r.contactKind === 'shield' ? 'shield' : 'body',
    attackerX: finiteNumber(r.attackerX, 0),
    attackerZ: finiteNumber(r.attackerZ, 0),
  }
}

export function parsePvpHitAck(raw: unknown): PvpHitAckPayload | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.matchId !== 'string') return null
  const hitId = Math.round(finiteNumber(r.hitId, -1))
  if (hitId < 0) return null
  return {
    matchId: r.matchId,
    round: Math.max(1, Math.round(finiteNumber(r.round, 1))),
    hitId,
    appliedDamage: Math.max(0, finiteNumber(r.appliedDamage, 0)),
    blockedImpact: Math.max(0, finiteNumber(r.blockedImpact, 0)),
    hp: Math.max(0, finiteNumber(r.hp, 0)),
    maxHp: Math.max(1, finiteNumber(r.maxHp, PVP_DEFAULT_MAX_HP)),
    dead: r.dead === true,
  }
}

/**
 * Determines whether a raised shield facing `defenderYaw` intercepts an attack
 * coming from `(attackerX, attackerZ)` toward `(defenderX, defenderZ)`.
 */
export function isShieldBlockingIncomingHit(
  defenderX: number,
  defenderZ: number,
  defenderYaw: number,
  attackerX: number,
  attackerZ: number,
  shieldActive: boolean,
  shieldRaised: boolean,
  reportedContactKind: 'body' | 'shield',
): boolean {
  if (!shieldActive || !shieldRaised) return false
  if (reportedContactKind === 'shield') return true
  const dx = attackerX - defenderX
  const dz = attackerZ - defenderZ
  const len = Math.hypot(dx, dz)
  if (len < 1e-4) return true
  const fx = Math.sin(defenderYaw)
  const fz = Math.cos(defenderYaw)
  const cos = (fx * dx + fz * dz) / len
  return cos >= PVP_SHIELD_BLOCK_COS
}
