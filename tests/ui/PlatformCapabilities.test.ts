import { describe, expect, it } from 'vitest'
import {
  detectPlatformCapabilities,
  type PlatformEnvSnapshot,
} from '../../src/platform/PlatformCapabilities'
import {
  desktopOnlyFooterLabel,
  isModeEnabledOnPlatform,
  MOBILE_PHASE1_MODES,
} from '../../src/platform/MobileFeatureGate'
import { isPortraitViewport } from '../../src/platform/ViewportOrientationGuard'
import { resolveRenderProfile } from '../../src/rendering/SceneRenderer'

function env(overrides: Partial<PlatformEnvSnapshot> = {}): PlatformEnvSnapshot {
  return {
    protocol: 'https:',
    hasElectronBridge: false,
    search: '',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
    maxTouchPoints: 0,
    coarsePointer: false,
    hoverNone: false,
    displayModeStandalone: false,
    navigatorStandalone: false,
    devicePixelRatio: 2,
    ...overrides,
  }
}

describe('PlatformCapabilities & MobileFeatureGate', () => {
  it('forces desktop mode on Electron even with touch query or coarse pointer', () => {
    const byProtocol = detectPlatformCapabilities(env({
      protocol: 'sagaburst:',
      search: '?touch=1',
      coarsePointer: true,
      hoverNone: true,
    }))
    const byBridge = detectPlatformCapabilities(env({
      hasElectronBridge: true,
      search: '?touch=1',
      coarsePointer: true,
      hoverNone: true,
    }))

    expect(byProtocol.isElectron).toBe(true)
    expect(byProtocol.isTouchMode).toBe(false)
    expect(byBridge.isElectron).toBe(true)
    expect(byBridge.isTouchMode).toBe(false)
  })

  it('honors valid ?touch=1|0 overrides, ignores invalid values, and distinguishes touch laptops', () => {
    const forcedOn = detectPlatformCapabilities(env({ search: '?touch=1' }))
    const forcedOff = detectPlatformCapabilities(env({
      search: '?touch=0',
      coarsePointer: true,
      hoverNone: true,
    }))
    const invalidOverride = detectPlatformCapabilities(env({
      search: '?touch=maybe',
      coarsePointer: true,
      hoverNone: true,
    }))
    const touchLaptop = detectPlatformCapabilities(env({
      coarsePointer: true,
      hoverNone: false,
      maxTouchPoints: 10,
    }))

    expect(forcedOn.isTouchMode).toBe(true)
    expect(forcedOff.isTouchMode).toBe(false)
    expect(invalidOverride.isTouchMode).toBe(true)
    expect(touchLaptop.isTouchMode).toBe(false)
  })

  it('detects iPhone/iPadOS, standalone PWA, and sanitizes invalid devicePixelRatio', () => {
    const ipadPwa = detectPlatformCapabilities(env({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      maxTouchPoints: 5,
      coarsePointer: true,
      hoverNone: true,
      navigatorStandalone: true,
      devicePixelRatio: Number.NaN,
    }))
    const androidStandalone = detectPlatformCapabilities(env({
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
      displayModeStandalone: true,
      devicePixelRatio: 0,
    }))

    expect(ipadPwa.isIOS).toBe(true)
    expect(ipadPwa.isStandalonePwa).toBe(true)
    expect(ipadPwa.devicePixelRatio).toBe(1)
    expect(androidStandalone.isIOS).toBe(false)
    expect(androidStandalone.isStandalonePwa).toBe(true)
    expect(androidStandalone.devicePixelRatio).toBe(1)
  })

  it('exposes only quick-duel on touch Phase 1 and derives desktop-only footer copy', () => {
    expect([...MOBILE_PHASE1_MODES]).toEqual(['quick-duel'])
    expect(isModeEnabledOnPlatform('quick-duel', { isTouchMode: true })).toBe(true)
    expect(isModeEnabledOnPlatform('reference', { isTouchMode: true })).toBe(false)
    expect(isModeEnabledOnPlatform('career', { isTouchMode: true })).toBe(false)
    expect(isModeEnabledOnPlatform('career', { isTouchMode: false })).toBe(true)

    const footer = desktopOnlyFooterLabel({ isTouchMode: true })
    expect(footer).not.toBeNull()
    expect(footer).toContain('生涯')
    expect(footer).toContain('圖鑑')
    expect(desktopOnlyFooterLabel({ isTouchMode: false })).toBeNull()
  })

  it('caps touch backing-store pixels within 1.6M px without MSAA and keeps desktop policy intact', () => {
    const desktop = resolveRenderProfile({ isTouchMode: false, devicePixelRatio: 2 }, 1920, 1080, 1.5)
    expect(desktop).toEqual({ maxPixelRatio: 1.5, antialias: true })

    const iphone = resolveRenderProfile({ isTouchMode: true, devicePixelRatio: 3 }, 852, 393, 2)
    expect(iphone.antialias).toBe(false)
    expect(iphone.maxPixelRatio).toBe(1.5)

    const ipadPro = resolveRenderProfile({ isTouchMode: true, devicePixelRatio: 2 }, 1366, 1024, 2)
    expect(ipadPro.antialias).toBe(false)
    expect(ipadPro.maxPixelRatio).toBeGreaterThanOrEqual(1)
    expect(1366 * 1024 * ipadPro.maxPixelRatio * ipadPro.maxPixelRatio).toBeLessThanOrEqual(1_600_000 + 1)

    const invalidViewport = resolveRenderProfile({ isTouchMode: true, devicePixelRatio: 3 }, 0, 0, 2)
    expect(invalidViewport).toEqual({ maxPixelRatio: 1, antialias: false })
  })

  it('evaluates portrait blocking from visualViewport/inner dimensions with media fallback', () => {
    expect(isPortraitViewport({ width: 393, height: 852, mediaMatchesPortrait: true })).toBe(true)
    expect(isPortraitViewport({ width: 852, height: 393, mediaMatchesPortrait: false })).toBe(false)
    // Prefer concrete viewport aspect when Split View or soft keyboard disagrees with media query
    expect(isPortraitViewport({ width: 500, height: 800, mediaMatchesPortrait: false })).toBe(true)
    expect(isPortraitViewport({ width: 800, height: 500, mediaMatchesPortrait: true })).toBe(false)
    // Fallback to media query when dimensions are zero/invalid
    expect(isPortraitViewport({ width: 0, height: 0, mediaMatchesPortrait: true })).toBe(true)
    expect(isPortraitViewport({ width: 0, height: 0, mediaMatchesPortrait: false })).toBe(false)
  })
})
