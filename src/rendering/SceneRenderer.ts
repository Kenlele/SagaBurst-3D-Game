import * as THREE from 'three'
import type { PlatformCapabilities } from '../platform/PlatformCapabilities'
import { registerTextureRenderer } from '../world/RuntimeGltfLoader'

/** Pixel-ratio cap for Town and Career arena scenes. */
export const GAMEPLAY_SCENE_MAX_PIXEL_RATIO = 1.5
/** Pixel-ratio cap for the battle scene (Game), which ships its own perf query overrides. */
export const BATTLE_SCENE_MAX_PIXEL_RATIO = 2

const TOUCH_MAX_BACKING_PIXELS = 1_600_000
const TOUCH_MIN_PIXEL_RATIO = 1
const TOUCH_MAX_PIXEL_RATIO = 1.5

export interface SceneRendererOptions {
  /** Upper bound applied to `devicePixelRatio`. */
  maxPixelRatio: number
  /** Multiplier applied after the cap (DEV half-resolution probes). Defaults to 1. */
  pixelRatioScale?: number
  /** Enable WebGL MSAA. Defaults to true (desktop); touch profiles disable MSAA. */
  antialias?: boolean
  /** PCF soft shadows on by default. */
  shadows?: boolean
  /** Omit to keep the three.js default exposure. */
  toneMappingExposure?: number
}

export interface RenderProfile {
  readonly maxPixelRatio: number
  readonly antialias: boolean
}

/**
 * Pure render budget derivation: preserves desktop MSAA/DPR while capping touch
 * backing-store pixel count at <= 1.6M px without MSAA to avoid iOS Jetsam OOM.
 */
export function resolveRenderProfile(
  caps: Pick<PlatformCapabilities, 'isTouchMode' | 'devicePixelRatio'>,
  viewportWidth: number,
  viewportHeight: number,
  desktopMaxPixelRatio: number,
): RenderProfile {
  if (!caps.isTouchMode) {
    return { maxPixelRatio: desktopMaxPixelRatio, antialias: true }
  }
  if (
    !Number.isFinite(viewportWidth)
    || !Number.isFinite(viewportHeight)
    || viewportWidth <= 0
    || viewportHeight <= 0
  ) {
    return { maxPixelRatio: TOUCH_MIN_PIXEL_RATIO, antialias: false }
  }
  const budgetRatio = Math.sqrt(TOUCH_MAX_BACKING_PIXELS / (viewportWidth * viewportHeight))
  const maxPixelRatio = Math.max(TOUCH_MIN_PIXEL_RATIO, Math.min(TOUCH_MAX_PIXEL_RATIO, budgetRatio))
  return { maxPixelRatio, antialias: false }
}

/**
 * Applies the shared full-window scene policy: capped pixel ratio, window size,
 * PCF soft shadows, sRGB output and ACES filmic tone mapping.
 */
export function configureSceneRenderer(renderer: THREE.WebGLRenderer, options: SceneRendererOptions): void {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, options.maxPixelRatio) * (options.pixelRatioScale ?? 1))
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.shadowMap.enabled = options.shadows ?? true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  if (options.toneMappingExposure !== undefined) renderer.toneMappingExposure = options.toneMappingExposure
}

/** Creates a renderer configured with {@link configureSceneRenderer}. */
export function createSceneRenderer(options: SceneRendererOptions): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: options.antialias ?? true })
  registerTextureRenderer(renderer)
  configureSceneRenderer(renderer, options)
  return renderer
}

/**
 * Keeps camera aspect, renderer size, and optional dynamic pixel ratio in step with
 * both `window.resize` and `visualViewport.resize` until `signal` aborts.
 */
export function bindWindowResize(
  camera: THREE.PerspectiveCamera,
  renderer: THREE.WebGLRenderer,
  signal: AbortSignal,
  resolvePixelRatio?: (width: number, height: number) => number,
): void {
  let lastWidth = Math.round(window.visualViewport?.width ?? window.innerWidth)
  let lastHeight = Math.round(window.visualViewport?.height ?? window.innerHeight)

  const handleResize = (): void => {
    const width = Math.max(1, Math.round(window.visualViewport?.width ?? window.innerWidth))
    const height = Math.max(1, Math.round(window.visualViewport?.height ?? window.innerHeight))
    if (width === lastWidth && height === lastHeight) return
    lastWidth = width
    lastHeight = height
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    if (resolvePixelRatio) {
      renderer.setPixelRatio(resolvePixelRatio(width, height))
    }
    renderer.setSize(width, height)
  }

  window.addEventListener('resize', handleResize, { signal })
  window.visualViewport?.addEventListener('resize', handleResize, { signal })
}

/** Prevents default browser context-loss handling and notifies the scene to pause and show recovery UI. */
export function bindWebGLContextLossGuard(
  canvas: HTMLCanvasElement,
  onLost: () => void,
  signal?: AbortSignal,
): void {
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    onLost()
  }, signal ? { signal } : undefined)
}
