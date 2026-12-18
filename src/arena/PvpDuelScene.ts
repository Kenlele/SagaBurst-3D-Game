import * as THREE from 'three'
import { SoundManager, playAppliedPunchHit } from '../audio/SoundManager'
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera'
import {
  createNpcCombatActorRef,
  type CombatDamageMethod,
  type CombatEvent,
} from '../combat/CombatAttribution'
import { getAntiCavalryMultiplier } from '../combat/CombatBalance'
import { damagePlayer } from '../combat/DamageRouter'
import { calculatePlayerMeleeDamage } from '../combat/PlayerMeleeDamage'
import { ProjectileAdmission } from '../combat/ProjectileAdmission'
import { ProjectileContactQuery } from '../combat/ProjectileContactQuery'
import { weaponShieldImpact, type CombatContact } from '../combat/ShieldBlocking'
import { traceFistStrike, unarmedDamage } from '../combat/UnarmedCombat'
import { coopSession } from '../coop/CoopLink'
import { showCoopToast } from '../coop/CoopLobbyUI'
import { separateLocalPlayerFromPeer } from '../coop/CoopMission'
import { angleDelta } from '../coop/CoopProtocol'
import {
  isShieldBlockingIncomingHit,
  parsePvpDuelConfig,
  parsePvpFire,
  parsePvpHit,
  parsePvpHitAck,
  parsePvpPeerState,
  PVP_COUNTDOWN_SECONDS,
  PVP_SYNC_HZ,
  type PvpDuelConfig,
  type PvpFirePayload,
  type PvpHitAckPayload,
  type PvpHitPayload,
  type PvpPeerStateFrame,
} from '../coop/PvpProtocol'
import {
  createPointerLockSession,
  createTouchControlSession,
  type InputControlSession,
} from '../input/InputControlSession'
import { TouchCombatAdapter, resolveSecondaryMode } from '../input/TouchCombatAdapter'
import { TouchControlsOverlay } from '../input/TouchControlsOverlay'
import { TouchStateMachine } from '../input/TouchStateMachine'
import { platformCapabilities, type PlatformCapabilities } from '../platform/PlatformCapabilities'
import { getViewportOrientationGuard } from '../platform/ViewportOrientationGuard'
import { Player } from '../player/Player'
import { PLAYER_FOOT_OFFSET } from '../player/PlayerFootBody'
import { PlayerInput } from '../player/PlayerInput'
import {
  GAMEPLAY_SCENE_MAX_PIXEL_RATIO,
  bindWebGLContextLossGuard,
  bindWindowResize,
  createSceneRenderer,
  resolveRenderProfile,
} from '../rendering/SceneRenderer'
import { resolveCombatSkill } from '../rpg/CombatSkillProgression'
import { InventoryManager } from '../rpg/InventoryManager'
import { SkillManager, syncPlayerSkillCombatLevels } from '../rpg/SkillManager'
import { CombatTargetHud } from '../ui/CombatTargetHud'
import { DamageNumbers } from '../ui/DamageNumbers'
import { HpBar } from '../ui/HpBar'
import { QuiverUI } from '../ui/QuiverUI'
import { StaminaBar } from '../ui/StaminaBar'
import { ArrowProjectile, type ProjectileVisualKind } from '../world/ArrowProjectile'
import type { CombatAction } from '../world/CharacterCombatAnimator'
import type { CharacterFaction } from '../world/CharacterVisuals'
import { HumanoidAssetRegistry } from '../world/HumanoidAssetRegistry'
import { AIType, Faction, NPC, type NpcNetworkDescriptor } from '../world/NPC'
import { configureSharedKtx2WorkerLimit } from '../world/RuntimeGltfLoader'
import { ArenaEquipmentMenu } from './ArenaEquipmentMenu'
import { ArenaPanel } from './CareerArenaSession'
import { createDuelArena, type DuelArenaEnvironment } from './DuelArena'
import { DUEL_ARENA_LABELS } from './DuelArenaCatalog'
import { quickDuelPlayerInventorySpec } from './QuickDuelConfig'

const PLAYER_HALF_HEIGHT = 0.95
const SYNC_INTERVAL = 1 / PVP_SYNC_HZ
const RANGED_ACTIONS: ReadonlySet<CombatAction> = new Set(['bowAim', 'bowRelease', 'pilumThrow'])
const PVP_HUD_STYLE_ID = 'pvp-duel-hud-style'

export interface PvpDuelCallbacks {
  onReturnToMenu(): void
}

interface PvpShot {
  arrow: ArrowProjectile
  mine: boolean
  age: number
}

function factionLabel(faction: CharacterFaction): string {
  return faction === 'viking' ? '維京' : '羅馬'
}

function installPvpHudStyles(): void {
  if (document.getElementById(PVP_HUD_STYLE_ID)) return
  const style = document.createElement('style')
  style.id = PVP_HUD_STYLE_ID
  style.textContent = `
    #pvp-scoreboard{position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:9200;display:flex;flex-direction:column;align-items:center;gap:2px;padding:7px 16px;border-radius:10px;background:rgba(18,14,10,.82);border:1px solid #8a6a3a;color:#f6e9cf;font:13px/1.35 system-ui;pointer-events:none;text-align:center;min-width:240px}
    #pvp-scoreboard .pvp-score-main{font-size:16px;font-weight:700;letter-spacing:.05em;color:#ffd98a}
    #pvp-scoreboard .pvp-score-sub{font-size:12px;color:#cbb997}
    #pvp-banner{position:fixed;top:36%;left:50%;transform:translate(-50%,-50%);z-index:9300;padding:14px 32px;border-radius:12px;background:rgba(16,12,8,.86);border:2px solid #c6984d;color:#ffe4a0;font:700 32px/1.2 system-ui;letter-spacing:.08em;pointer-events:none;text-align:center;text-shadow:0 2px 10px rgba(0,0,0,.75)}
  `
  document.head.append(style)
}

/**
 * Online & LAN 1v1 PvP Duel Arena.
 * Both players control their own Player locally and fight each other in real time
 * across Cloudflare Workers or LAN WebSocket relay, with live shield blocking,
 * melee sweeps, unarmed strikes, bow/pilum projectiles, 3-2-1 countdown, and
 * instant consecutive rematches.
 */
export class PvpDuelScene {
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 900)
  private readonly link = coopSession()
  private readonly session: InputControlSession
  private readonly input: PlayerInput
  private readonly hp = new HpBar()
  private readonly stamina = new StaminaBar()
  private readonly quiver = new QuiverUI()
  private readonly targetHud = new CombatTargetHud()
  private readonly damageNumbers = new DamageNumbers()
  private readonly skills = new SkillManager()
  private readonly sound: SoundManager
  private readonly panel = new ArenaPanel('pvp-duel-panel')
  private readonly shotContacts = new ProjectileContactQuery()
  private readonly projectileAdmission = new ProjectileAdmission(48, 0)
  private readonly listeners = new AbortController()
  private readonly unsubscribers: Array<() => void> = []
  private readonly aimPoint = new THREE.Vector3()
  private readonly lastPlayerPos = new THREE.Vector3()

  private config: PvpDuelConfig
  private arena!: DuelArenaEnvironment
  private inventory!: InventoryManager
  private player!: Player
  private opponent!: NPC
  private opponentLookKey = ''
  private orbit!: ThirdPersonCamera
  private equipment?: ArenaEquipmentMenu
  private touchStateMachine?: TouchStateMachine
  private touchAdapter?: TouchCombatAdapter
  private touchOverlay?: TouchControlsOverlay
  private unsubscribeOrientation: (() => void) | null = null
  private scoreboardEl?: HTMLDivElement
  private bannerEl?: HTMLDivElement

  private readonly isHost: boolean
  private readonly myFaction: CharacterFaction
  private readonly opponentFaction: CharacterFaction
  private readonly opponentName: string

  private shots: PvpShot[] = []
  private peerState: PvpPeerStateFrame | null = null
  private peerReady = false
  private opponentSmoothedPos = new THREE.Vector3()
  private opponentSmoothedYaw = 0
  private opponentHp: number
  private opponentMaxHp: number

  private syncTimer = 0
  private syncSeq = 0
  private nextHitId = 1
  private readonly processedHits = new Set<number>()
  private countdown = PVP_COUNTDOWN_SECONDS
  private elapsed = 0
  private damageDealt = 0
  private myWins = 0
  private peerWins = 0
  private finished = false
  private rematchRequested = false
  private contextLost = false
  private orientationBlocked = false
  private raf = 0
  private last = 0
  private disposed = false

  private constructor(
    private readonly container: HTMLElement,
    private readonly renderer: THREE.WebGLRenderer,
    config: PvpDuelConfig,
    private readonly callbacks: PvpDuelCallbacks,
    private readonly caps: PlatformCapabilities,
  ) {
    this.config = config
    this.isHost = this.link.isHost
    this.myFaction = this.isHost ? config.hostFaction : config.guestFaction
    this.opponentFaction = this.isHost ? config.guestFaction : config.hostFaction
    this.opponentName = `${this.isHost ? '對手（隊友）' : '對手（主機）'} · ${factionLabel(this.opponentFaction)}`
    this.opponentHp = config.maxHp
    this.opponentMaxHp = config.maxHp
    this.session = caps.isTouchMode
      ? createTouchControlSession()
      : createPointerLockSession(window.location.search.includes('nolock'))
    this.input = new PlayerInput(this.session)
    this.sound = new SoundManager({ preloadOnStart: !caps.isTouchMode })
  }

  static async create(
    container: HTMLElement,
    config: PvpDuelConfig,
    callbacks: PvpDuelCallbacks,
    progress: (text: string) => void = () => {},
  ): Promise<PvpDuelScene> {
    const caps = platformCapabilities()
    const viewportW = window.visualViewport?.width ?? window.innerWidth
    const viewportH = window.visualViewport?.height ?? window.innerHeight
    const renderProfile = resolveRenderProfile(caps, viewportW, viewportH, GAMEPLAY_SCENE_MAX_PIXEL_RATIO)
    const renderer = createSceneRenderer({
      maxPixelRatio: renderProfile.maxPixelRatio,
      antialias: renderProfile.antialias,
      toneMappingExposure: config.arenaId === 'roman-colosseum' ? 1.08 : 1.2,
    })
    const instance = new PvpDuelScene(container, renderer, config, callbacks, caps)
    try {
      await instance.initialize(progress)
      return instance
    } catch (error) {
      instance.dispose()
      throw error
    }
  }

  private async initialize(progress: (text: string) => void): Promise<void> {
    installPvpHudStyles()
    const mySpec = quickDuelPlayerInventorySpec(this.myFaction)
    const oppSpec = quickDuelPlayerInventorySpec(this.opponentFaction)

    progress(`正在載入${DUEL_ARENA_LABELS[this.config.arenaId]} 1v1 線上決鬥…`)
    if (this.caps.isTouchMode) configureSharedKtx2WorkerLimit(1)

    await HumanoidAssetRegistry.preloadOrdinaryTargets(
      [
        { faction: this.myFaction, tier: mySpec.playerVisualTier },
        { faction: this.opponentFaction, tier: oppSpec.playerVisualTier },
      ],
      2,
    )
    if (this.disposed) return

    this.container.appendChild(this.renderer.domElement)
    this.arena = createDuelArena(this.config.arenaId, this.scene)

    this.inventory = new InventoryManager(mySpec.initialLoadout, null, this.myFaction)
    const initialIds = new Set(
      [mySpec.initialLoadout.meleeWeaponId, mySpec.initialLoadout.rangedWeaponId, mySpec.initialLoadout.shieldId]
        .filter((id): id is string => Boolean(id)),
    )
    for (const id of mySpec.poolIds) {
      if (!initialIds.has(id)) this.inventory.addWeapon(id)
    }

    this.player = new Player(this.scene, this.myFaction, null, mySpec.playerVisualTier)
    this.player.setMaxHp(this.config.maxHp, true)
    this.player.setDamageHud(this.hp)
    syncPlayerSkillCombatLevels(this.player, this.skills.skillState)
    this.player.onFireArrow = event => {
      this.fireLocalProjectile(event.origin, event.direction, event.speed, event.damage, event.visualKind)
    }

    this.resetPlayerToSpawn()
    this.orbit = new ThirdPersonCamera(this.camera, this.player)
    this.orbit.setYaw(this.mySpawn().yaw + Math.PI)

    this.buildOpponentPuppet(
      this.opponentFaction,
      oppSpec.initialLoadout.meleeWeaponId,
      oppSpec.initialLoadout.rangedWeaponId,
      oppSpec.initialLoadout.shieldId,
    )

    this.mountHud()
    this.bindInput()
    this.bindNetwork()

    if (this.isHost) {
      this.link.send({ t: 'pvp_start', config: this.config })
    } else {
      this.peerReady = true
      this.link.send({ t: 'pvp_ready', matchId: this.config.matchId, round: this.config.round })
    }

    this.sendLocalState(0)
    this.refreshHud()
    progress('準備完成')
  }

  private mySpawn(): { x: number; y: number; z: number; yaw: number } {
    return this.isHost ? this.arena.spawns.player : this.arena.spawns.opponent
  }

  private opponentSpawn(): { x: number; y: number; z: number; yaw: number } {
    return this.isHost ? this.arena.spawns.opponent : this.arena.spawns.player
  }

  private resetPlayerToSpawn(): void {
    const spawn = this.mySpawn()
    this.player.resetForScene(spawn.x, spawn.y + PLAYER_HALF_HEIGHT, spawn.z)
    this.player.setMaxHp(this.config.maxHp, true)
    this.player.shield.reset()
    this.player.faceDirection(Math.sin(spawn.yaw), Math.cos(spawn.yaw))
    this.lastPlayerPos.copy(this.player.position)
  }

  private buildOpponentPuppet(
    faction: CharacterFaction,
    melee: string | null,
    ranged: string | null,
    shield: string | null,
  ): void {
    const key = `${faction}|${melee ?? ''}|${ranged ?? ''}|${shield ?? ''}`
    if (this.opponent && this.opponentLookKey === key) return
    const prevPos = this.opponent ? this.opponent.group.position.clone() : null
    const prevYaw = this.opponent ? this.opponent.group.rotation.y : null
    this.opponent?.dispose()

    const spawn = this.opponentSpawn()
    const x = prevPos?.x ?? spawn.x
    const y = prevPos?.y ?? spawn.y
    const z = prevPos?.z ?? spawn.z
    const yaw = prevYaw ?? spawn.yaw

    const descriptor: NpcNetworkDescriptor = {
      x,
      z,
      y,
      faction: Faction.ENEMY,
      characterFaction: faction,
      aiType: ranged && !melee ? AIType.RANGED : AIType.MELEE,
      name: this.opponentName,
      tier: 3,
      loadout: { meleeWeaponId: melee, rangedWeaponId: ranged, shieldId: shield, mountId: null },
      characterTier: 3,
    }
    const npc = NPC.fromNetworkDescriptor(this.scene, descriptor, event => this.emit(event, 0))
    npc.coopPuppet = true
    npc.respawnEnabled = false
    npc.applyCoopMaxHp(this.config.maxHp)
    npc.group.position.set(x, y, z)
    npc.group.rotation.y = yaw
    this.opponent = npc
    this.opponentLookKey = key
    this.opponentSmoothedPos.set(x, y, z)
    this.opponentSmoothedYaw = yaw
  }

  private mountHud(): void {
    this.scoreboardEl = document.createElement('div')
    this.scoreboardEl.id = 'pvp-scoreboard'
    this.bannerEl = document.createElement('div')
    this.bannerEl.id = 'pvp-banner'
    document.body.append(this.scoreboardEl, this.bannerEl)
    this.hp.setFill(this.player.hpRatio)
    this.quiver.setArrowCount(this.player.arrowCount)
    this.targetHud.show(this.opponentName, 1)
  }

  private refreshHud(): void {
    if (this.scoreboardEl) {
      const me = `你 (${factionLabel(this.myFaction)})`
      const opp = `對手 (${factionLabel(this.opponentFaction)})`
      const waitHint = !this.link.peerConnected
        ? '等待對手加入房間…'
        : !this.peerReady
          ? '等待對手載入場景…'
          : 'I 背包換裝 · 右鍵舉盾格擋 · ESC 選單'
      this.scoreboardEl.innerHTML =
        `<div class="pvp-score-main">${me} ${this.myWins} : ${this.peerWins} ${opp}</div>` +
        `<div class="pvp-score-sub">${DUEL_ARENA_LABELS[this.config.arenaId]} · 第 ${this.config.round} 回合 · ${waitHint}</div>`
    }

    if (this.bannerEl) {
      if (this.finished) {
        this.bannerEl.hidden = true
      } else if (!this.link.peerConnected) {
        this.bannerEl.hidden = false
        const roomTag = this.link.state.roomCode ? `房號 ${this.link.state.roomCode}` : '連線房間'
        this.bannerEl.textContent = `等待對手加入（${roomTag}）…`
      } else if (!this.peerReady) {
        this.bannerEl.hidden = false
        this.bannerEl.textContent = '對手正在載入競技場…'
      } else if (this.countdown > 0) {
        this.bannerEl.hidden = false
        this.bannerEl.textContent = `第 ${this.config.round} 回合 · ${Math.ceil(this.countdown)}`
      } else if (this.elapsed < 0.9) {
        this.bannerEl.hidden = false
        this.bannerEl.textContent = '開戰！'
      } else {
        this.bannerEl.hidden = true
      }
    }
  }

  private bindNetwork(): void {
    this.unsubscribers.push(
      this.link.on('hello', () => {
        if (this.isHost) {
          this.link.send({ t: 'pvp_start', config: this.config })
          this.sendLocalState(0)
        } else {
          this.link.send({ t: 'pvp_ready', matchId: this.config.matchId, round: this.config.round })
        }
      }),
      this.link.on('hub', message => {
        if (message.event === 'peer-joined' && this.isHost) {
          this.link.send({ t: 'pvp_start', config: this.config })
          this.sendLocalState(0)
        } else if (message.event === 'peer-left') {
          this.peerReady = false
          showCoopToast('對手已暫時斷線或離開房間。', 5)
          this.refreshHud()
        }
      }),
      this.link.on('pvp_ready', message => {
        if (message.matchId === this.config.matchId && message.round === this.config.round) {
          this.peerReady = true
          this.sendLocalState(0)
          this.refreshHud()
        }
      }),
      this.link.on('pvp_start', message => {
        const next = parsePvpDuelConfig(message.config)
        if (!next) return
        if (next.matchId === this.config.matchId && next.round === this.config.round) {
          this.peerReady = true
          this.link.send({ t: 'pvp_ready', matchId: next.matchId, round: next.round })
          this.refreshHud()
          return
        }
        this.startNewRound(next)
      }),
      this.link.on('pvp_state', message => {
        const frame = parsePvpPeerState(message.state)
        if (!frame || frame.matchId !== this.config.matchId || frame.round !== this.config.round) return
        if (this.peerState && frame.seq < this.peerState.seq) return
        this.peerReady = true
        this.peerState = frame
        this.opponentHp = frame.hp
        this.opponentMaxHp = frame.maxHp
        this.buildOpponentPuppet(frame.faction, frame.melee, frame.rangedId, frame.shield)
        this.targetHud.show(this.opponentName, Math.max(0, Math.min(1, frame.hp / Math.max(1, frame.maxHp))))
        if (frame.dead && !this.finished && !this.player.dead) {
          this.finishDuel(true)
        }
      }),
      this.link.on('pvp_fire', message => {
        const fire = parsePvpFire(message.fire)
        if (!fire || fire.matchId !== this.config.matchId || fire.round !== this.config.round) return
        this.spawnRemoteProjectile(fire)
      }),
      this.link.on('pvp_hit', message => {
        const hit = parsePvpHit(message.hit)
        if (!hit || hit.matchId !== this.config.matchId || hit.round !== this.config.round) return
        this.handleIncomingHit(hit)
      }),
      this.link.on('pvp_hit_ack', message => {
        const ack = parsePvpHitAck(message.ack)
        if (!ack || ack.matchId !== this.config.matchId || ack.round !== this.config.round) return
        this.handleHitAck(ack)
      }),
      this.link.on('pvp_rematch_req', message => {
        if (message.matchId !== this.config.matchId) return
        if (this.isHost) {
          showCoopToast('對手請求再戰一場！點擊「再戰一場」立刻開打。', 5)
        }
      }),
      this.link.on('pvp_leave', () => {
        showCoopToast('對手已離開 1v1 決鬥房間。', 6)
        this.peerReady = false
        this.refreshHud()
      }),
      this.link.onChange(() => this.refreshHud()),
    )
  }

  private bindInput(): void {
    const signal = this.listeners.signal
    const orientationGuard = getViewportOrientationGuard()
    this.orientationBlocked = Boolean(orientationGuard?.blocked)
    if (orientationGuard) {
      this.unsubscribeOrientation = orientationGuard.subscribe(blocked => {
        this.orientationBlocked = blocked
        if (blocked) {
          this.input.clear()
          this.touchAdapter?.reset()
          if (this.caps.isTouchMode) this.session.release('orientation')
        } else if (this.caps.isTouchMode && !this.finished && !this.panel.isOpen && !this.equipment?.visible) {
          this.session.acquire()
        }
      })
    }

    window.addEventListener('pointerdown', () => {
      this.sound.unlockAudio()
    }, { passive: true, signal })

    this.equipment = new ArenaEquipmentMenu(
      this.input,
      this.skills,
      this.inventory,
      this.renderer.domElement,
      () => !this.disposed && !this.finished && !this.panel.isOpen && !this.orientationBlocked && !this.contextLost,
      undefined,
      {
        session: this.session,
        onEquipChanged: () => {
          this.syncSecondaryMode()
          this.sendLocalState(0)
        },
        onVisibilityChange: visible => {
          this.touchOverlay?.setVisible(!visible && !this.panel.isOpen && !this.finished)
          if (!visible) this.syncSecondaryMode()
        },
      },
    )

    if (this.caps.isTouchMode) {
      this.touchStateMachine = new TouchStateMachine()
      this.touchAdapter = new TouchCombatAdapter(this.touchStateMachine, this.input)
      this.touchOverlay = new TouchControlsOverlay(
        this.touchStateMachine,
        this.touchAdapter,
        {
          onBackpack: () => this.equipment?.toggle(),
          onPause: () => this.openPausePanel(),
          onUserGesture: () => this.sound.unlockAudio(),
        },
        orientationGuard,
      )
      this.syncSecondaryMode()
    } else {
      this.renderer.domElement.addEventListener('click', () => {
        this.sound.unlockAudio()
        if (!this.panel.isOpen && !this.equipment?.visible && !this.finished) {
          if (!window.location.search.includes('nolock')) {
            this.session.acquire(this.renderer.domElement)
          }
        }
      }, { signal })

      window.addEventListener('keydown', event => {
        if (event.code !== 'Escape' || event.repeat) return
        if (this.equipment?.visible || this.finished) return
        event.preventDefault()
        if (this.panel.isOpen) this.resumeFromPause()
        else this.openPausePanel()
      }, { signal })
    }

    bindWindowResize(this.camera, this.renderer, signal, (width, height) => {
      const nextProfile = resolveRenderProfile(this.caps, width, height, GAMEPLAY_SCENE_MAX_PIXEL_RATIO)
      return Math.min(window.devicePixelRatio || 1, nextProfile.maxPixelRatio)
    })

    bindWebGLContextLossGuard(this.renderer.domElement, () => {
      if (this.disposed) return
      this.contextLost = true
      this.input.clear()
      this.touchAdapter?.reset()
      this.touchOverlay?.setVisible(false)
      this.session.release('context-lost')
      this.panel.show('畫面已暫停（WebGL 資源重置）', '瀏覽器暫時回收了 3D 繪圖資源，請點擊下方按鈕重新整理。')
      this.panel.button('重新整理', () => window.location.reload())
      this.panel.button('返回主選單', () => this.returnToMenu())
    }, signal)
  }

  private syncSecondaryMode(): void {
    if (!this.touchOverlay) return
    this.touchOverlay.setSecondaryMode(resolveSecondaryMode(this.inventory))
  }

  start(): void {
    this.last = performance.now()
    if (this.caps.isTouchMode && !this.orientationBlocked) {
      this.session.acquire()
    }
    const frame = (time: number): void => {
      if (this.disposed) return
      this.raf = requestAnimationFrame(frame)
      const dt = Math.min(0.05, Math.max(0, (time - this.last) / 1000))
      this.last = time
      this.update(dt)
      if (!this.contextLost) {
        this.renderer.render(this.scene, this.camera)
      }
    }
    this.raf = requestAnimationFrame(frame)
  }

  private canFight(): boolean {
    return !this.finished && this.link.peerConnected && this.peerReady && this.countdown <= 0
  }

  private update(dt: number): void {
    if (this.disposed || this.contextLost) return

    // Always keep opponent animation & network sync alive even while local pause/equipment menu is open.
    this.updateOpponentPuppet(dt)
    this.updateShots(dt)
    this.arena.update(dt)
    this.damageNumbers.update(dt, this.camera)

    const uiBlocked = this.orientationBlocked || Boolean(this.equipment?.visible) || this.panel.isOpen
    if (this.finished) {
      this.sendStateIfDue(dt, 0)
      return
    }

    if (this.link.peerConnected && this.peerReady) {
      if (this.countdown > 0) {
        this.countdown = Math.max(0, this.countdown - dt)
      } else {
        this.elapsed += dt
      }
    }

    const fighting = this.canFight()
    const prevX = this.player.position.x
    const prevZ = this.player.position.z

    if (uiBlocked) {
      this.input.clear()
      this.touchAdapter?.reset()
    } else if (!fighting) {
      // Allow looking around during countdown without moving or swinging prematurely.
      this.orbit.update(this.input, dt, this.arena.obstacles)
      this.input.clear()
      this.touchAdapter?.reset()
    } else {
      this.orbit.update(this.input, dt, this.arena.obstacles)
      this.player.update(
        dt,
        this.input,
        this.orbit.cameraYaw,
        this.orbit.getAimPoint(this.aimPoint),
        this.arena.obstacles,
        this.stamina,
        this.quiver,
        this.sound,
        this.inventory,
        this.skills.getRangedMultiplier(),
        true,
      )
      this.touchAdapter?.tick()
      this.touchStateMachine?.setAiming(this.player.isRangedAimViewActive)

      if (!this.player.dead && this.player.isGrounded) {
        this.arena.constrainGroundedBody(this.player.group.position)
      }

      separateLocalPlayerFromPeer(this.player, this.opponent, this.arena.obstacles)
      this.checkLocalMelee()
    }

    const planarSpeed = dt > 1e-4
      ? Math.hypot(this.player.position.x - prevX, this.player.position.z - prevZ) / dt
      : 0
    this.lastPlayerPos.copy(this.player.position)

    this.hp.setFill(this.player.hpRatio)
    this.quiver.setArrowCount(this.player.arrowCount)
    this.targetHud.show(this.opponentName, Math.max(0, Math.min(1, this.opponentHp / Math.max(1, this.opponentMaxHp))))
    this.refreshHud()
    this.sendStateIfDue(dt, planarSpeed)

    if (this.player.dead && !this.finished) {
      this.sendLocalState(0)
      this.finishDuel(false)
    }
  }

  private updateOpponentPuppet(dt: number): void {
    const distance = this.opponent.group.position.distanceTo(this.camera.position)
    const target = this.peerState
    if (!target) {
      const spawn = this.opponentSpawn()
      this.opponent.updateCoopPuppet(dt, distance, {
        x: spawn.x,
        y: spawn.y,
        z: spawn.z,
        yaw: spawn.yaw,
        speed: 0,
        action: 'idle',
        ranged: false,
        shieldRaised: false,
        sprinting: false,
        draw: 0,
        hp: this.config.maxHp,
        dead: false,
      })
      return
    }

    const alpha = 1 - Math.exp(-dt * 18)
    const distToTarget = Math.hypot(
      target.x - this.opponentSmoothedPos.x,
      target.y - this.opponentSmoothedPos.y,
      target.z - this.opponentSmoothedPos.z,
    )
    if (distToTarget > 6) {
      this.opponentSmoothedPos.set(target.x, target.y, target.z)
      this.opponentSmoothedYaw = target.yaw
    } else {
      this.opponentSmoothedPos.lerp(new THREE.Vector3(target.x, target.y, target.z), alpha)
      this.opponentSmoothedYaw += angleDelta(this.opponentSmoothedYaw, target.yaw) * alpha
    }

    this.opponent.updateCoopPuppet(dt, distance, {
      x: this.opponentSmoothedPos.x,
      y: this.opponentSmoothedPos.y,
      z: this.opponentSmoothedPos.z,
      yaw: this.opponentSmoothedYaw,
      speed: target.speed,
      action: target.action,
      ranged: target.ranged,
      shieldRaised: target.shieldRaised,
      sprinting: target.sprinting,
      draw: target.draw,
      hp: target.hp,
      dead: target.dead,
      meleeStowed: target.meleeStowed,
      shieldStowed: target.shieldStowed,
    })
  }

  private sendStateIfDue(dt: number, speed: number): void {
    if (!this.link.connected) return
    this.syncTimer += dt
    if (this.syncTimer < SYNC_INTERVAL) return
    this.syncTimer %= SYNC_INTERVAL
    this.sendLocalState(speed)
  }

  private sendLocalState(speed: number): void {
    if (!this.link.connected) return
    const action = this.player.combatAnimationAction
    const p = this.player.position
    const state: PvpPeerStateFrame = {
      matchId: this.config.matchId,
      round: this.config.round,
      seq: ++this.syncSeq,
      x: p.x,
      y: p.y - PLAYER_FOOT_OFFSET,
      z: p.z,
      yaw: this.player.facingYaw,
      speed,
      action,
      ranged: this.player.isAiming || RANGED_ACTIONS.has(action),
      shieldRaised: this.player.shield.shieldRaised,
      sprinting: speed > 5.2,
      draw: this.player.bowDrawRatio,
      meleeStowed: !this.inventory.activeMelee,
      shieldStowed: !this.inventory.shieldEnabled || !this.inventory.equippedShield,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      dead: this.player.dead,
      faction: this.myFaction,
      melee: this.inventory.equippedMelee?.id ?? null,
      rangedId: this.inventory.equippedRanged?.id ?? null,
      shield: this.inventory.shieldEnabled ? this.inventory.equippedShield?.id ?? null : null,
    }
    this.link.send({ t: 'pvp_state', state })
  }

  private checkLocalMelee(): void {
    if (this.player.dead || this.opponent.dead || !this.canFight()) {
      this.player.consumeFistStrikes()
      return
    }
    const targets = [this.opponent]
    const activeMelee = this.inventory.activeMelee
    if (!activeMelee) {
      for (const strike of this.player.consumeFistStrikes()) {
        const contact = traceFistStrike(strike, this.player.position, targets, this.arena.obstacles)
        if (!contact) continue
        const amount = unarmedDamage(this.skills.getMultiplier('unarmed'), this.player.heroAssetId)
        this.sendHitToOpponent(amount, 'melee', 'unarmed', contact)
      }
      return
    }
    if (!this.player.isHitFrame(this.inventory.equippedMelee)) return
    const damage = calculatePlayerMeleeDamage({
      baseDamage: activeMelee.damageMax,
      combatKind: activeMelee.combatKind,
      isLance: activeMelee.isLance === true,
      isMounted: false,
      mountSpeed: 0,
      oneHandedMultiplier: this.skills.getMultiplier(
        resolveCombatSkill('melee', activeMelee, Boolean(this.inventory.shieldEnabled && this.inventory.equippedShield))!,
      ),
      faction: this.player.characterFaction,
      hasShield: this.inventory.shieldEnabled,
      heroAssetId: this.player.heroAssetId ?? undefined,
    })
    const contact = this.player.weaponSweep.traceFirst(targets, [], null)
    if (!contact) return
    this.player.markHitProcessed()
    const amount = Math.round(damage.damage * getAntiCavalryMultiplier(activeMelee.combatKind, false, false))
    this.sendHitToOpponent(amount, 'melee', activeMelee.id, contact)
  }

  private sendHitToOpponent(
    amount: number,
    method: CombatDamageMethod,
    weaponId: string,
    contact?: CombatContact,
  ): void {
    if (amount <= 0 || this.finished || !this.link.peerConnected) return
    const hit: PvpHitPayload = {
      matchId: this.config.matchId,
      round: this.config.round,
      hitId: this.nextHitId++,
      amount,
      method,
      weaponId,
      weaponImpact: weaponShieldImpact(weaponId, false),
      attackSource: contact?.attackSource === 'unarmed' ? 'unarmed' : 'weapon',
      contactKind: contact?.kind === 'shield' ? 'shield' : 'body',
      attackerX: this.player.position.x,
      attackerZ: this.player.position.z,
    }
    this.link.send({ t: 'pvp_hit', hit })
  }

  private handleIncomingHit(hit: PvpHitPayload): void {
    if (this.finished || this.player.dead || this.countdown > 0) return
    if (this.processedHits.has(hit.hitId)) return
    this.processedHits.add(hit.hitId)

    const blocked = isShieldBlockingIncomingHit(
      this.player.position.x,
      this.player.position.z,
      this.player.facingYaw,
      hit.attackerX,
      hit.attackerZ,
      this.player.shield.active,
      this.player.shield.shieldRaised,
      hit.contactKind,
    )

    const contact: CombatContact = blocked
      ? {
          kind: 'shield',
          time: 0,
          ...(hit.attackSource === 'unarmed' ? { attackSource: 'unarmed' } : {}),
        }
      : {
          kind: 'body',
          time: 0,
          ...(hit.attackSource === 'unarmed' ? { attackSource: 'unarmed' } : {}),
        }

    const result = damagePlayer(
      this.player,
      hit.amount,
      this.hp,
      this.inventory.shieldEnabled ? this.inventory.equippedShield?.id ?? null : null,
      {
        contact,
        hostileToTarget: true,
        source: createNpcCombatActorRef(this.opponent),
        method: hit.method,
        weaponId: hit.weaponId,
        emit: event => this.emit(event, 0),
      },
    )

    if (result.appliedDamage > 0) {
      if (hit.method === 'projectile') this.sound.playProjectileImpact(0, true)
      else if (hit.attackSource !== 'unarmed') this.sound.playSwordHit(0, true)
    } else if (result.blockedImpact > 0) {
      this.sound.playSwordHit(0, false)
    }

    const ack: PvpHitAckPayload = {
      matchId: this.config.matchId,
      round: this.config.round,
      hitId: hit.hitId,
      appliedDamage: Math.round(result.appliedDamage),
      blockedImpact: Math.round(result.blockedImpact),
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      dead: this.player.dead,
    }
    this.link.send({ t: 'pvp_hit_ack', ack })
    this.sendLocalState(0)

    if (this.player.dead) {
      this.finishDuel(false)
    }
  }

  private handleHitAck(ack: PvpHitAckPayload): void {
    this.opponentHp = ack.hp
    this.opponentMaxHp = ack.maxHp
    this.targetHud.show(this.opponentName, Math.max(0, Math.min(1, ack.hp / Math.max(1, ack.maxHp))))
    if (ack.appliedDamage > 0) {
      this.damageDealt += ack.appliedDamage
      this.damageNumbers.spawn(ack.appliedDamage, this.opponent.combatPosition.clone().add(new THREE.Vector3(0, 1.1, 0)))
      this.sound.playSwordHit(0, true)
    } else if (ack.blockedImpact > 0) {
      showCoopToast('攻擊被對手舉盾格擋！', 1.4)
      this.sound.playSwordHit(0, false)
    }
    if (ack.dead && !this.finished && !this.player.dead) {
      this.finishDuel(true)
    }
  }

  private fireLocalProjectile(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    speed: number,
    damage: number,
    visualKind?: ProjectileVisualKind,
  ): boolean {
    if (this.player.dead || !this.canFight()) return this.projectileAdmission.reject()
    const kind: 'arrow' | 'pilum' = visualKind === 'pilum' ? 'pilum' : 'arrow'
    const launched = this.projectileAdmission.launch(this.shots.length, 0, false, () => {
      this.shots.push({
        arrow: new ArrowProjectile(this.scene, origin, direction, speed, damage, Faction.PLAYER, true, visualKind ?? kind),
        mine: true,
        age: 0,
      })
      this.sound.playBowRelease(0, true, 0)
    })
    if (launched && this.link.peerConnected) {
      const fire: PvpFirePayload = {
        matchId: this.config.matchId,
        round: this.config.round,
        ox: origin.x,
        oy: origin.y,
        oz: origin.z,
        dx: direction.x,
        dy: direction.y,
        dz: direction.z,
        speed,
        damage,
        kind,
        visualKind: visualKind ?? kind,
      }
      this.link.send({ t: 'pvp_fire', fire })
    }
    return launched
  }

  private spawnRemoteProjectile(fire: PvpFirePayload): void {
    const origin = new THREE.Vector3(fire.ox, fire.oy, fire.oz)
    const dir = new THREE.Vector3(fire.dx, fire.dy, fire.dz)
    if (dir.lengthSq() < 1e-6) return
    dir.normalize()
    this.projectileAdmission.launch(this.shots.length, 0, false, () => {
      this.shots.push({
        arrow: new ArrowProjectile(this.scene, origin, dir, fire.speed, fire.damage, Faction.ENEMY, false, fire.visualKind),
        mine: false,
        age: 0,
      })
      this.sound.playBowRelease(0, false, origin.distanceTo(this.player.combatPosition))
    })
  }

  private updateShots(dt: number): void {
    if (!this.shots.length) return
    for (const shot of this.shots) {
      if (!shot.arrow.isAlive) continue
      shot.age += dt
      const step = shot.arrow.stepFlight(dt)
      if (!step) continue
      const targets: (Player | NPC)[] = shot.mine ? [this.opponent] : [this.player]
      const hit = this.shotContacts.find(step.from, step.to, {
        world: { kind: 'town', practiceTargets: [], traceSiege: () => null },
        obstacles: this.arena.obstacles,
        targets,
        acceptsTarget: target => !target.dead,
      })
      if (hit) {
        if (hit.kind === 'actor' && shot.mine && hit.target instanceof NPC) {
          this.sendHitToOpponent(
            shot.arrow.damage,
            'projectile',
            this.inventory.equippedRanged?.id ?? 'elven_runebow',
            hit.contact,
          )
        }
        shot.arrow.destroy()
        continue
      }
      if (shot.age > 5) shot.arrow.destroy()
    }
    this.shots = this.shots.filter(shot => shot.arrow.isAlive)
  }

  private emit(event: CombatEvent, lod = 0): void {
    playAppliedPunchHit(event, this.sound, lod, event.source.actorType === 'player')
  }

  private openPausePanel(): void {
    if (this.finished || this.disposed) return
    this.input.clear()
    this.touchAdapter?.reset()
    this.touchOverlay?.setVisible(false)
    this.session.release('pause')
    this.panel.show(
      '1v1 線上 PK 選單',
      `${DUEL_ARENA_LABELS[this.config.arenaId]} · 比數 ${this.myWins} : ${this.peerWins}\n（注意：線上對戰不會暫停對手的時間）`,
    )
    this.panel.button('繼續戰鬥', () => this.resumeFromPause())
    if (this.isHost) {
      this.panel.button('重新開始本回合', () => this.hostTriggerNextRound())
    }
    this.panel.button('離開決鬥（返回主選單）', () => this.returnToMenu())
  }

  private resumeFromPause(): void {
    this.panel.close()
    this.touchOverlay?.setVisible(true)
    if (this.caps.isTouchMode && !this.orientationBlocked) {
      this.session.acquire()
    } else if (!this.caps.isTouchMode && !window.location.search.includes('nolock')) {
      this.session.acquire(this.renderer.domElement)
    }
  }

  private finishDuel(victory: boolean): void {
    if (this.finished) return
    this.finished = true
    if (victory) this.myWins++
    else this.peerWins++
    this.input.clear()
    this.touchAdapter?.reset()
    this.touchOverlay?.setVisible(false)
    this.session.release('result')
    this.refreshHud()
    const seconds = Math.max(1, Math.round(this.elapsed))
    this.panel.show(
      victory ? '⚔️ 1v1 PK 勝利！' : '💀 1v1 PK 落敗',
      `${DUEL_ARENA_LABELS[this.config.arenaId]} · 第 ${this.config.round} 回合\n目前比數：你 ${this.myWins} : ${this.peerWins} 對手\n耗時：${seconds} 秒 · 造成傷害：${Math.round(this.damageDealt)}`,
    )
    if (this.isHost) {
      this.panel.button('再戰一場（下一回合）', () => this.hostTriggerNextRound())
    } else {
      this.panel.button('請求再戰一場', () => {
        if (this.rematchRequested) return
        this.rematchRequested = true
        this.link.send({ t: 'pvp_rematch_req', matchId: this.config.matchId, round: this.config.round })
        showCoopToast('已送出再戰請求，等待主機開啟下一回合…', 4)
      })
    }
    this.panel.button('返回主選單', () => this.returnToMenu())
  }

  private hostTriggerNextRound(): void {
    if (!this.isHost) return
    const next: PvpDuelConfig = {
      ...this.config,
      round: this.config.round + 1,
    }
    this.link.send({ t: 'pvp_start', config: next })
    this.startNewRound(next)
  }

  private startNewRound(next: PvpDuelConfig): void {
    this.config = next
    this.panel.close()
    this.finished = false
    this.rematchRequested = false
    this.countdown = PVP_COUNTDOWN_SECONDS
    this.elapsed = 0
    this.damageDealt = 0
    this.syncSeq = 0
    this.processedHits.clear()
    this.peerState = null
    this.opponentHp = next.maxHp
    this.opponentMaxHp = next.maxHp
    this.damageNumbers.clear()
    for (const shot of this.shots) shot.arrow.destroy()
    this.shots = []

    this.resetPlayerToSpawn()
    this.orbit.setYaw(this.mySpawn().yaw + Math.PI)

    const oppSpawn = this.opponentSpawn()
    this.opponentSmoothedPos.set(oppSpawn.x, oppSpawn.y, oppSpawn.z)
    this.opponentSmoothedYaw = oppSpawn.yaw
    if (this.opponent.dead) {
      this.opponent.respawn({ x: oppSpawn.x, y: oppSpawn.y, z: oppSpawn.z, yaw: oppSpawn.yaw })
    } else {
      this.opponent.group.position.set(oppSpawn.x, oppSpawn.y, oppSpawn.z)
      this.opponent.group.rotation.y = oppSpawn.yaw
    }
    this.opponent.applyCoopMaxHp(next.maxHp)

    this.hp.setFill(this.player.hpRatio)
    this.quiver.setArrowCount(this.player.arrowCount)
    this.targetHud.show(this.opponentName, 1)
    this.syncSecondaryMode()
    this.touchOverlay?.setVisible(true)

    if (!this.isHost) {
      this.peerReady = true
      this.link.send({ t: 'pvp_ready', matchId: next.matchId, round: next.round })
    } else {
      this.peerReady = this.link.peerConnected
    }
    this.sendLocalState(0)
    this.refreshHud()

    if (this.caps.isTouchMode && !this.orientationBlocked) {
      this.session.acquire()
    } else if (!this.caps.isTouchMode && !window.location.search.includes('nolock')) {
      this.session.acquire(this.renderer.domElement)
    }
  }

  private returnToMenu(): void {
    this.link.send({ t: 'pvp_leave', matchId: this.config.matchId })
    this.dispose()
    this.callbacks.onReturnToMenu()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.raf)
    for (const off of this.unsubscribers.splice(0)) off()
    this.unsubscribeOrientation?.()
    this.listeners.abort()
    this.scoreboardEl?.remove()
    this.bannerEl?.remove()
    this.touchOverlay?.dispose()
    this.equipment?.dispose()
    this.panel.close()
    this.inventory?.dispose()
    this.input.dispose()
    this.session.dispose()
    this.targetHud.dispose()
    this.damageNumbers.clear()
    for (const shot of this.shots) shot.arrow.destroy()
    this.shots = []
    this.opponent?.dispose()
    this.player?.dispose()
    this.arena?.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
