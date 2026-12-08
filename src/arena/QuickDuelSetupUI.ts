import './quick-duel.css'
import type { OrdinarySoldierTier } from '../combat/OrdinarySoldierProfile'
import type { CharacterFaction } from '../world/CharacterVisuals'
import { DUEL_ARENA_LABELS, type DuelArenaId } from './DuelArenaCatalog'
import { DEFAULT_QUICK_DUEL_CONFIG, type QuickDuelConfig } from './QuickDuelConfig'

/**
 * Single-page landscape setup card for standalone lightweight 1v1 duels.
 * All interactive controls meet >= 44px hit-target and >= 16px font constraints.
 */
export class QuickDuelSetupUI {
  private root: HTMLDivElement | null = null
  private playerFaction: CharacterFaction
  private arenaId: DuelArenaId
  private opponentTier: OrdinarySoldierTier

  constructor(initial: QuickDuelConfig = DEFAULT_QUICK_DUEL_CONFIG) {
    this.playerFaction = initial.playerFaction
    this.arenaId = initial.arenaId
    this.opponentTier = initial.opponentTier
  }

  mount(
    parent: HTMLElement,
    onStart: (config: QuickDuelConfig) => void,
    onBack: () => void,
  ): void {
    this.destroy()
    const root = document.createElement('div')
    root.id = 'quick-duel-setup'

    const card = document.createElement('div')
    card.className = 'quick-duel-card'

    const header = document.createElement('div')
    header.className = 'quick-duel-header'
    const title = document.createElement('h1')
    title.textContent = '快速 1v1 競技場'
    const subtitle = document.createElement('span')
    subtitle.textContent = '輕量步戰對決 · 背包可切換劍盾／弓箭'
    header.append(title, subtitle)

    const factionRow = this.buildChoiceRow<CharacterFaction>(
      '玩家陣營',
      [
        { value: 'viking', label: '維京 Viking' },
        { value: 'roman', label: '羅馬 Roman' },
      ],
      () => this.playerFaction,
      value => { this.playerFaction = value },
    )

    const arenaRow = this.buildChoiceRow<DuelArenaId>(
      '競技場地',
      [
        { value: 'roman-colosseum', label: DUEL_ARENA_LABELS['roman-colosseum'] },
        { value: 'viking-valhalla', label: DUEL_ARENA_LABELS['viking-valhalla'] },
      ],
      () => this.arenaId,
      value => { this.arenaId = value },
    )

    const tierRow = this.buildChoiceRow<OrdinarySoldierTier>(
      '對手難度',
      [
        { value: 1, label: 'T1 新兵' },
        { value: 2, label: 'T2 士兵' },
        { value: 3, label: 'T3 老兵' },
      ],
      () => this.opponentTier,
      value => { this.opponentTier = value },
    )

    const actions = document.createElement('div')
    actions.className = 'quick-duel-actions'

    const backBtn = document.createElement('button')
    backBtn.type = 'button'
    backBtn.id = 'quick-duel-back'
    backBtn.className = 'quick-duel-btn quick-duel-btn-back'
    backBtn.textContent = '返回主選單'
    backBtn.addEventListener('click', () => onBack())

    const startBtn = document.createElement('button')
    startBtn.type = 'button'
    startBtn.id = 'quick-duel-start'
    startBtn.className = 'quick-duel-btn quick-duel-btn-start'
    startBtn.textContent = '開始對決'
    startBtn.addEventListener('click', () => {
      onStart({
        playerFaction: this.playerFaction,
        arenaId: this.arenaId,
        opponentTier: this.opponentTier,
      })
    })

    actions.append(backBtn, startBtn)
    card.append(header, factionRow, arenaRow, tierRow, actions)
    root.appendChild(card)
    parent.appendChild(root)
    this.root = root
  }

  destroy(): void {
    this.root?.remove()
    this.root = null
  }

  private buildChoiceRow<T extends string | number>(
    labelText: string,
    options: readonly { value: T; label: string }[],
    getCurrent: () => T,
    setCurrent: (value: T) => void,
  ): HTMLDivElement {
    const row = document.createElement('div')
    row.className = 'quick-duel-row'
    const label = document.createElement('div')
    label.className = 'quick-duel-label'
    label.textContent = labelText
    const group = document.createElement('div')
    group.className = 'quick-duel-options'

    const buttons: HTMLButtonElement[] = []
    const syncSelected = (): void => {
      const current = getCurrent()
      buttons.forEach((btn, idx) => {
        const active = options[idx].value === current
        btn.classList.toggle('selected', active)
        btn.setAttribute('aria-pressed', String(active))
      })
    }

    for (const option of options) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'quick-duel-opt'
      btn.textContent = option.label
      btn.addEventListener('click', () => {
        setCurrent(option.value)
        syncSelected()
      })
      buttons.push(btn)
      group.appendChild(btn)
    }

    syncSelected()
    row.append(label, group)
    return row
  }
}
