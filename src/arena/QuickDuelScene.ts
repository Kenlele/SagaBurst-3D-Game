import * as THREE from 'three'
import { SoundManager, playAppliedPunchHit } from '../audio/SoundManager'
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera'
import {
  createNpcCombatActorRef,
  createPlayerCombatActorRef,
  type CombatDamageMethod,
  type CombatEvent,
} from '../combat/CombatAttribution'
import { getAntiCavalryMultiplier } from '../combat/CombatBalance'
import { damageNpc, damagePlayer } from '../combat/DamageRouter'
import { getOrdinarySoldierHp } from '../combat/OrdinarySoldierProfile'
import { calculatePlayerMeleeDamage } from '../combat/PlayerMeleeDamage'
import { ProjectileAdmission } from '../combat/ProjectileAdmission'
import { ProjectileContactQuery } from '../combat/ProjectileContactQuery'
import type { CombatContact } from '../combat/ShieldBlocking'
import { traceFistStrike, unarmedDamage } from '../combat/UnarmedCombat'
import {
  createPointerLockSession,
  createTouchControlSession,
  type InputControlSession,
} from '../input/InputControlSession'
import { TouchCombatAdapter, resolveSecondaryMode } from '../input/TouchCombatAdapter'
import { TouchControlsOverlay } from '../input/TouchControlsOverlay'
import { TouchStateMachine } from '../input/TouchStateMachine'
import { NavigationWorld } from '../navigation/NavigationWorld'
import { platformCapabilities, type PlatformCapabilities } from '../platform/PlatformCapabilities'
import { getViewportOrientationGuard } from '../platform/ViewportOrientationGuard'
import { Player } from '../player/Player'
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
import { ArrowProjectile } from '../world/ArrowProjectile'
import { HumanoidAssetRegistry } from '../world/HumanoidAssetRegistry'
import { AIType, Faction, NPC } from '../world/NPC'
import { configureSharedKtx2WorkerLimit } from '../world/RuntimeGltfLoader'
import { resolveEntityCollision } from '../world/Terrain'
import { ArenaEquipmentMenu } from './ArenaEquipmentMenu'
import { ArenaPanel } from './CareerArenaSession'
import { createDuelArena, type DuelArenaEnvironment } from './DuelArena'
import { DUEL_ARENA_LABELS } from './DuelArenaCatalog'
import { ArenaChaseRoute, ArenaSupportTracker, arenaStandingFeet } from './DuelArenaChase'
import {
  quickDuelOpponentFaction,
  quickDuelOpponentLoadout,
  quickDuelPlayerInventorySpec,
  type QuickDuelConfig,
} from './QuickDuelConfig'

const PLAYER_HALF_HEIGHT = 0.95

export interface QuickDuelCallbacks {
  onChangeSettings(current: QuickDuelConfig): void
  onReturnToMenu(): void
}

interface QuickDuelShot {
  arrow: ArrowProjectile
  player: boolean
  source?: NPC
  age: number
}

/**
 * Standalone lightweight foot-combat 1v1 arena scene for mobile/tablet and desktop quick play.
 * Reuses procedural DuelArena, Player, NPC, ThirdPersonCamera, DamageRouter, and EquipmentUI
 * with scoped tier-aware humanoid preloading and zero Career/save side effects.
 */
export class QuickDuelScene {
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 900)
  private readonly session: InputControlSession
  private readonly input: PlayerInput
  private readonly hp = new HpBar()
  private readonly stamina = new StaminaBar()
  private readonly quiver = new QuiverUI()
  private readonly targetHud = new CombatTargetHud()
  private readonly damageNumbers = new DamageNumbers()
  private readonly skills = new SkillManager()
  private readonly sound: SoundManager
  private readonly panel = new ArenaPanel('quick-duel-panel')
  private readonly shotContacts = new ProjectileContactQuery()
  private readonly projectileAdmission = new ProjectileAdmission(48, 0)
  private readonly navigation = new NavigationWorld({ minX: -120, maxX: 120, minZ: -120, maxZ: 120 })
  private readonly stairNavigation = new NavigationWorld({ minX: -120, maxX: 120, minZ: -120, maxZ: 120 })
  private readonly chaseRoute: ArenaChaseRoute
  private readonly playerSupport = new ArenaSupportTracker()
  private readonly listeners = new AbortController()
  private readonly aimPoint = new THREE.Vector3()

  private arena!: DuelArenaEnvironment
  private inventory!: InventoryManager
  private player!: Player
  private opponent!: NPC
  private orbit!: ThirdPersonCamera
  private equipment?: ArenaEquipmentMenu
  private touchStateMachine?: TouchStateMachine
  private touchAdapter?: TouchCombatAdapter
  private touchOverlay?: TouchControlsOverlay
  private unsubscribeOrientation: (() => void) | null = null

  private shots: QuickDuelShot[] = []
  private playerFeet = { x: 0, y: 0, z: 0 }
  private chaseWaypoint: { x: number; z: number } | null = null
  private chaseCommand = 900_000
  private elapsed = 0
  private damageDealt = 0
  private finished = false
  private contextLost = false
  private orientationBlocked = false
  private raf = 0
  private last = 0
  private disposed = false

  private constructor(
    private readonly container: HTMLElement,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly config: QuickDuelConfig,
    private readonly callbacks: QuickDuelCallbacks,
    private readonly caps: PlatformCapabilities,
  ) {
    this.chaseRoute = new ArenaChaseRoute(config.arenaId)
    this.session = caps.isTouchMode
      ? createTouchControlSession()
      : createPointerLockSession(window.location.search.includes('nolock'))
    this.input = new PlayerInput(this.session)
    this.sound = new SoundManager({ preloadOnStart: !caps.isTouchMode })
  }

  static async create(
    container: HTMLElement,
    config: QuickDuelConfig,
    callbacks: QuickDuelCallbacks,
    progress: (text: string) => void = () => {},
  ): Promise<QuickDuelScene> {
    const caps = platformCapabilities()
    const viewportW = window.visualViewport?.width ?? window.innerWidth
    const viewportH = window.visualViewport?.height ?? window.innerHeight
    const renderProfile = resolveRenderProfile(caps, viewportW, viewportH, GAMEPLAY_SCENE_MAX_PIXEL_RATIO)
    const renderer = createSceneRenderer({
      maxPixelRatio: renderProfile.maxPixelRatio,
      antialias: renderProfile.antialias,
      toneMappingExposure: config.arenaId === 'roman-colosseum' ? 1.08 : 1.2,
    })
    const instance = new QuickDuelScene(container, renderer, config, callbacks, caps)
    try {
      await instance.initialize(progress)
      return instance
    } catch (error) {
      instance.dispose()
      throw error
    }
  }

  private async initialize(progress: (text: string) => void): Promise<void> {
    const playerSpec = quickDuelPlayerInventorySpec(this.config.playerFaction)
    const opponentFaction = quickDuelOpponentFaction(this.config.playerFaction)

    progress(`正在載入${DUEL_ARENA_LABELS[this.config.arenaId]}與步戰角色…`)
    if (this.caps.isTouchMode) {
      configureSharedKtx2WorkerLimit(1)
    }

    await HumanoidAssetRegistry.preloadOrdinaryTargets(
      [
        { faction: this.config.playerFaction, tier: playerSpec.playerVisualTier },
        { faction: opponentFaction, tier: this.config.opponentTier },
      ],
      2,
    )
    if (this.disposed) return

    this.container.appendChild(this.renderer.domElement)
    this.arena = createDuelArena(this.config.arenaId, this.scene)
    this.navigation.sync(this.arena.obstacles)
    this.stairNavigation.sync([])

    this.inventory = new InventoryManager(playerSpec.initialLoadout, null, this.config.playerFaction)
    const initialIds = new Set(
      [
        playerSpec.initialLoadout.meleeWeaponId,
        playerSpec.initialLoadout.rangedWeaponId,
        playerSpec.initialLoadout.shieldId,
      ].filter((id): id is string => Boolean(id)),
    )
    for (const id of playerSpec.poolIds) {
      if (!initialIds.has(id)) this.inventory.addWeapon(id)
    }

    this.player = new Player(this.scene, this.config.playerFaction, null, playerSpec.playerVisualTier)
    this.player.setMaxHp(getOrdinarySoldierHp(this.config.playerFaction, playerSpec.playerVisualTier), true)
    this.player.setDamageHud(this.hp)
    syncPlayerSkillCombatLevels(this.player, this.skills.skillState)
    this.player.onFireArrow = event =>
      this.fire(event.origin, event.direction, event.speed, event.damage, 'arrow', undefined, event.visualKind)

    this.resetPlayerToSpawn()
    this.orbit = new ThirdPersonCamera(this.camera, this.player)
    this.orbit.setYaw(this.arena.spawns.player.yaw + Math.PI)

    this.opponent = this.spawnOpponent()
    this.hp.setFill(this.player.hpRatio)
    this.quiver.setArrowCount(this.player.arrowCount)
    this.targetHud.show(this.opponent.name, this.opponent.hpRatio)

    this.bindInput()
    progress('準備完成')
  }

  private resetPlayerToSpawn(): void {
    const spawn = this.arena.spawns.player
    this.player.resetForScene(spawn.x, spawn.y + PLAYER_HALF_HEIGHT, spawn.z)
    this.player.setMaxHp(getOrdinarySoldierHp(this.config.playerFaction, 3), true)
    this.playerFeet = this.playerSupport.observe(spawn, true)
    this.player.faceDirection(Math.sin(spawn.yaw), Math.cos(spawn.yaw))
  }

  private spawnOpponent(): NPC {
    const opponentFaction = quickDuelOpponentFaction(this.config.playerFaction)
    const spec = quickDuelOpponentLoadout(opponentFaction, this.config.opponentTier)
    const spawn = this.arena.spawns.opponent
    const npc = new NPC(
      this.scene,
      spawn.x,
      spawn.z,
      Faction.ENEMY,
      spec.faction,
      AIType.MELEE,
      spec.name,
      spec.tier,
      false,
      spec.loadout,
      spec.presetId,
    )
    npc.respawnEnabled = false
    npc.group.position.set(spawn.x, spawn.y, spawn.z)
    npc.group.rotation.y = spawn.yaw
    npc.setTacticalOrder('attack')
    return npc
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

    // Persistent lightweight audio unlock gesture for iOS background/'interrupted' recovery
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
        onEquipChanged: () => this.syncSecondaryMode(),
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
    const mode = resolveSecondaryMode(this.inventory)
    this.touchOverlay.setSecondaryMode(mode)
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

  private update(dt: number): void {
    if (this.disposed || this.contextLost) return
    if (this.orientationBlocked || this.equipment?.visible || this.panel.isOpen) {
      this.input.clear()
      this.touchAdapter?.reset()
      return
    }
    if (this.finished) {
      this.arena.update(dt)
      this.damageNumbers.update(dt, this.camera)
      const dist = this.opponent.group.position.distanceTo(this.camera.position)
      if (this.opponent.dead) {
        this.opponent.update(dt, this.player, [], [], this.arena.obstacles, this.hp, () => {}, () => false, false, dist)
      }
      return
    }

    this.elapsed += dt
    this.navigation.sync(this.arena.obstacles)
    this.navigation.beginFrame()
    this.stairNavigation.beginFrame()

    // Strict per-frame order: Camera -> Player -> TouchCombatAdapter.tick() -> NPC/Combat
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
    this.playerFeet = this.playerSupport.observe(
      arenaStandingFeet(this.player.position, null, PLAYER_HALF_HEIGHT),
      this.player.isGrounded,
    )

    this.updateOpponent(dt)
    this.melee()
    this.resolveBodies()
    this.updateShots(dt)
    this.arena.update(dt)
    this.damageNumbers.update(dt, this.camera)
    this.hp.setFill(this.player.hpRatio)
    this.quiver.setArrowCount(this.player.arrowCount)
    this.targetHud.show(this.opponent.name, this.opponent.hpRatio)

    if (this.opponent.dead) {
      this.finishDuel(true)
    } else if (this.player.dead) {
      this.finishDuel(false)
    }
  }

  private updateOpponent(dt: number): void {
    const actor = this.opponent
    const distance = actor.group.position.distanceTo(this.camera.position)
    if (actor.dead) {
      actor.update(dt, this.player, [], [], this.arena.obstacles, this.hp, () => {}, () => false, false, distance)
      return
    }

    const waypoint = !this.player.dead
      ? this.chaseRoute.next(
          { x: actor.combatPosition.x, y: actor.combatPosition.y, z: actor.combatPosition.z },
          this.playerFeet,
        )
      : null
    if (waypoint) {
      if (!this.chaseWaypoint || this.chaseWaypoint.x !== waypoint.x || this.chaseWaypoint.z !== waypoint.z) {
        this.chaseWaypoint = waypoint
        const target = new THREE.Vector3(waypoint.x, actor.combatPosition.y, waypoint.z)
        actor.assignFormationTarget(++this.chaseCommand, target, target.clone().sub(actor.combatPosition), 7)
      }
      actor.updateTownTravel(dt, distance, [], this.arena.obstacles, this.stairNavigation)
      return
    }
    if (this.chaseWaypoint) {
      this.chaseWaypoint = null
      actor.setTacticalOrder('attack')
    }
    actor.update(
      dt,
      this.player,
      [actor],
      [],
      this.arena.obstacles,
      this.hp,
      (damage, isPlayer) => {
        if (isPlayer) this.damagePlayerFrom(actor, damage, 'melee')
      },
      (origin, direction, kind) =>
        this.fire(origin, direction, actor.rangedProjectileSpeed, actor.rangedDamage, kind, actor),
      false,
      distance,
      null,
      null,
      this.navigation,
    )
  }

  private melee(): void {
    if (this.player.dead || this.opponent.dead) {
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
        this.hitOpponent(amount, 'melee', contact)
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
    this.hitOpponent(amount, 'melee', contact)
  }

  private emit(event: CombatEvent, lod = 0): void {
    playAppliedPunchHit(event, this.sound, lod, event.source.actorType === 'player')
  }

  private hitOpponent(amount: number, method: CombatDamageMethod, contact?: CombatContact): void {
    if (this.opponent.dead || amount <= 0) return
    const result = damageNpc(this.opponent, amount, {
      contact: contact ?? (method === 'melee' ? this.player.weaponSweep?.contact : undefined),
      source: createPlayerCombatActorRef(this.player),
      method,
      weaponId: method === 'projectile'
        ? this.inventory.equippedRanged?.id
        : (this.inventory.activeMelee?.id ?? 'unarmed'),
      emit: event => this.emit(event, this.opponent.currentLod),
    })
    if (!result.hitSuccess) return
    if (result.appliedDamage > 0) {
      this.damageDealt += result.appliedDamage
      this.damageNumbers.spawn(result.appliedDamage, this.opponent.combatPosition.clone().add(new THREE.Vector3(0, 1, 0)))
    }
    if (method === 'projectile') this.sound.playProjectileImpact(this.opponent.currentLod, true)
    else if (contact?.attackSource !== 'unarmed') this.sound.playSwordHit(this.opponent.currentLod, true)
    this.targetHud.show(result.targetName, result.hpRatio)
  }

  private damagePlayerFrom(source: NPC, amount: number, method: CombatDamageMethod, contact?: CombatContact): void {
    contact ??= source.unarmedContact
    const result = damagePlayer(
      this.player,
      amount,
      this.hp,
      this.inventory.shieldEnabled ? this.inventory.equippedShield?.id ?? null : null,
      {
        contact: contact ?? (method === 'melee' ? source.weaponSweep?.contact : undefined),
        hostileToTarget: true,
        source: createNpcCombatActorRef(source),
        method,
        weaponId: (method === 'projectile'
          ? source.rangedWeaponId
          : (contact?.attackSource === 'unarmed' ? 'unarmed' : source.meleeWeaponId)) ?? undefined,
        emit: event => this.emit(event, source.currentLod),
      },
    )
    if (result.appliedDamage <= 0) return
    if (method === 'projectile') this.sound.playProjectileImpact(0, true)
    else if (contact?.attackSource !== 'unarmed') this.sound.playSwordHit(0, true)
  }

  private fire(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    speed: number,
    damage: number,
    kind: 'arrow' | 'pilum',
    source?: NPC,
    visualKind?: 'arrow' | 'pilum',
  ): boolean {
    if (!source && this.player.dead) return this.projectileAdmission.reject()
    return this.projectileAdmission.launch(this.shots.length, 0, false, () => {
      this.shots.push({
        arrow: new ArrowProjectile(
          this.scene,
          origin,
          direction,
          speed,
          damage,
          source ? Faction.ENEMY : Faction.PLAYER,
          !source,
          visualKind ?? kind,
        ),
        player: !source,
        source,
        age: 0,
      })
      this.sound.playBowRelease(
        source ? source.currentLod : 0,
        !source,
        source ? origin.distanceTo(this.player.combatPosition) : 0,
      )
    })
  }

  private updateShots(dt: number): void {
    if (!this.shots.length) return
    for (const shot of this.shots) {
      if (!shot.arrow.isAlive) continue
      shot.age += dt
      const step = shot.arrow.stepFlight(dt)
      if (!step) continue
      const targets: (Player | NPC)[] = shot.player ? [this.opponent] : [this.player]
      const hit = this.shotContacts.find(step.from, step.to, {
        world: { kind: 'town', practiceTargets: [], traceSiege: () => null },
        obstacles: this.arena.obstacles,
        targets,
        acceptsTarget: target => !target.dead,
      })
      if (hit) {
        if (hit.kind === 'actor') {
          if (hit.target instanceof Player && shot.source) {
            this.damagePlayerFrom(shot.source, shot.arrow.damage, 'projectile', hit.contact)
          } else if (hit.target instanceof NPC && shot.player) {
            this.hitOpponent(shot.arrow.damage, 'projectile', hit.contact)
          }
        }
        shot.arrow.destroy()
        continue
      }
      if (shot.age > 5) shot.arrow.destroy()
    }
    this.shots = this.shots.filter(shot => shot.arrow.isAlive)
  }

  private resolveBodies(): void {
    if (this.player.dead || this.player.isFalling || this.opponent.dead) return
    if (this.opponent.combatPosition.distanceTo(this.player.combatPosition) > 3) return
    resolveEntityCollision(
      { position: this.player.group.position, radius: 0.42, height: 1.8, bottomOffset: 0.9, walkSurfaces: true },
      { position: this.opponent.combatPosition, radius: 0.42, height: 1.8, bottomOffset: 0, anchored: false, walkSurfaces: true },
      this.arena.obstacles,
    )
  }

  private openPausePanel(): void {
    if (this.finished || this.disposed) return
    this.input.clear()
    this.touchAdapter?.reset()
    this.touchOverlay?.setVisible(false)
    this.session.release('pause')
    this.panel.show(
      '暫停對決',
      `${DUEL_ARENA_LABELS[this.config.arenaId]} · ${this.opponent.name}`,
    )
    this.panel.button('繼續戰鬥', () => this.resumeFromPause())
    this.panel.button('再戰一場', () => this.rematch())
    this.panel.button('更換設定', () => this.changeSettings())
    this.panel.button('返回主選單', () => this.returnToMenu())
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
    this.input.clear()
    this.touchAdapter?.reset()
    this.touchOverlay?.setVisible(false)
    this.session.release('result')
    const seconds = Math.max(1, Math.round(this.elapsed))
    this.panel.show(
      victory ? '對決勝利' : '對決落敗',
      `${DUEL_ARENA_LABELS[this.config.arenaId]} · ${this.opponent.name}\n耗時：${seconds} 秒\n造成傷害：${Math.round(this.damageDealt)}`,
    )
    this.panel.button('再戰一場', () => this.rematch())
    this.panel.button('更換設定', () => this.changeSettings())
    this.panel.button('返回主選單', () => this.returnToMenu())
  }

  private rematch(): void {
    this.panel.close()
    this.finished = false
    this.elapsed = 0
    this.damageDealt = 0
    this.chaseWaypoint = null
    this.chaseRoute.reset()
    this.damageNumbers.clear()
    for (const shot of this.shots) shot.arrow.destroy()
    this.shots = []

    this.opponent.dispose()
    this.opponent = this.spawnOpponent()
    this.resetPlayerToSpawn()
    this.orbit.setYaw(this.arena.spawns.player.yaw + Math.PI)
    this.hp.setFill(this.player.hpRatio)
    this.quiver.setArrowCount(this.player.arrowCount)
    this.targetHud.show(this.opponent.name, this.opponent.hpRatio)
    this.syncSecondaryMode()
    this.touchOverlay?.setVisible(true)

    if (this.caps.isTouchMode && !this.orientationBlocked) {
      this.session.acquire()
    } else if (!this.caps.isTouchMode && !window.location.search.includes('nolock')) {
      this.session.acquire(this.renderer.domElement)
    }
  }

  private changeSettings(): void {
    const current = this.config
    this.dispose()
    this.callbacks.onChangeSettings(current)
  }

  private returnToMenu(): void {
    this.dispose()
    this.callbacks.onReturnToMenu()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.unsubscribeOrientation?.()
    this.listeners.abort()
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
