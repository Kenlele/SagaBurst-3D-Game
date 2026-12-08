import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { SoundManager } from '../../src/audio/SoundManager'

class MinimalAudioContext {
  state: AudioContextState | 'interrupted' = 'suspended'
  readonly resume = vi.fn(async (): Promise<void> => {
    if (this.state !== 'closed') this.state = 'running'
  })
  decodeAudioData = vi.fn(async () => ({ duration: 1 }))
  createBufferSource() {
    return { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), addEventListener: vi.fn() }
  }
  createGain() {
    return { gain: { value: 1 }, connect: vi.fn() }
  }
}

let ctx: MinimalAudioContext
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  ctx = new MinimalAudioContext()
  fetchMock = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }))
  vi.stubGlobal('window', { AudioContext: class { constructor() { return ctx } } })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('SoundManager iOS interrupt resume & lazy preload', () => {
  it('resumes interrupted and suspended contexts on unlockAudio() without resuming closed contexts', () => {
    const manager = new SoundManager({ preloadOnStart: false })
    onTestFinished(() => manager.cancelCareerAudio())

    ctx.resume.mockClear()
    ctx.state = 'interrupted'
    manager.unlockAudio()
    expect(ctx.resume).toHaveBeenCalledTimes(1)
    expect(ctx.state).toBe('running')

    ctx.state = 'suspended'
    manager.unlockAudio()
    expect(ctx.resume).toHaveBeenCalledTimes(2)
    expect(ctx.state).toBe('running')

    ctx.state = 'closed'
    manager.unlockAudio()
    expect(ctx.resume).toHaveBeenCalledTimes(2)
    expect(ctx.state).toBe('closed')
  })

  it('skips eager V3 pack preloading when preloadOnStart is false', () => {
    const manager = new SoundManager({ preloadOnStart: false })
    onTestFinished(() => manager.cancelCareerAudio())
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
