import type { PlatformCapabilities } from './PlatformCapabilities'

export type MainMenuModeId =
  | 'quick-duel'
  | 'career'
  | 'custom'
  | 'campaign'
  | 'reference'
  | 'training'
  | 'coop'

const ALL_MAIN_MENU_MODES: readonly MainMenuModeId[] = [
  'quick-duel',
  'career',
  'custom',
  'campaign',
  'reference',
  'training',
  'coop',
]

export const MAIN_MENU_MODE_LABELS: Readonly<Record<MainMenuModeId, string>> = {
  'quick-duel': '快速 1v1 競技場',
  career: '生涯模式',
  custom: '自訂戰鬥',
  campaign: '防守戰役',
  reference: '兵種與裝備圖鑑',
  training: '訓練場',
  coop: '區網合作 CO-OP',
}

/** Phase 1 touch entry points; expand here in Phase 2 to unlock additional modes in MainMenuUI. */
export const MOBILE_PHASE1_MODES: ReadonlySet<MainMenuModeId> = new Set<MainMenuModeId>([
  'quick-duel',
])

export function isModeEnabledOnPlatform(
  mode: MainMenuModeId,
  caps: Pick<PlatformCapabilities, 'isTouchMode'>,
): boolean {
  if (!caps.isTouchMode) return true
  return MOBILE_PHASE1_MODES.has(mode)
}

export function desktopOnlyFooterLabel(
  caps: Pick<PlatformCapabilities, 'isTouchMode'>,
): string | null {
  if (!caps.isTouchMode) return null
  const desktopOnly = ALL_MAIN_MENU_MODES
    .filter(mode => !MOBILE_PHASE1_MODES.has(mode))
    .map(mode => MAIN_MENU_MODE_LABELS[mode])
  return `桌面鍵鼠限定：${desktopOnly.join(' / ')}`
}
