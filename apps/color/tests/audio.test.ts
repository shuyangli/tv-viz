import { describe, expect, it } from 'vitest'
import { AudioAnalyser, SILENT, type AudioFeatures } from '../src/audio/analyser'
import { simulatedPacket } from '../src/audio/source'

const FRAME_MS = 1000 / 60
const PACKET_MS = 22

/** Runs the analyser over `seconds` of packets from `packetAt`, returning every frame's features. */
function run(analyser: AudioAnalyser, seconds: number, packetAt: (ms: number) => ReturnType<typeof simulatedPacket> | null, startMs = 0): AudioFeatures[] {
  const frames: AudioFeatures[] = []
  let nextPacket = startMs
  for (let now = startMs; now < startMs + seconds * 1000; now += FRAME_MS) {
    while (nextPacket <= now) {
      const packet = packetAt(nextPacket)
      if (packet) analyser.push(packet, nextPacket)
      nextPacket += PACKET_MS
    }
    frames.push(analyser.update(FRAME_MS / 1000, now))
  }
  return frames
}

const quiet = { volume: 0, bands: new Array(16).fill(0) as number[] }

describe('AudioAnalyser', () => {
  it('reports silence with no packets and with silent packets', () => {
    expect(run(new AudioAnalyser(), 3, () => null).every((f) => f === SILENT)).toBe(true)
    expect(run(new AudioAnalyser(), 3, () => quiet).every((f) => f === SILENT)).toBe(true)
  })

  it('finds the tempo of a steady beat', () => {
    const frames = run(new AudioAnalyser(), 10, simulatedPacket)
    const last = frames[frames.length - 1]
    expect(last.presence).toBeGreaterThan(0.99)
    expect(last.bpm).toBeGreaterThan(112)
    expect(last.bpm).toBeLessThan(128)
  })

  it('pulses once per beat', () => {
    const frames = run(new AudioAnalyser(), 10, simulatedPacket).slice(-300)
    let rises = 0
    for (let i = 2; i < frames.length; i++) {
      if (frames[i - 1].beat <= frames[i - 2].beat && frames[i].beat > frames[i - 1].beat) rises++
    }
    expect(rises).toBeGreaterThanOrEqual(9)
    expect(rises).toBeLessThanOrEqual(11)
  })

  it('keeps every feature within 0 to 1', () => {
    for (const f of run(new AudioAnalyser(), 6, simulatedPacket)) {
      for (const value of [f.presence, f.level, f.bass, f.mid, f.treble, f.beat, f.energy]) {
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(1)
      }
    }
  })

  it('reads a quiet room like a loud one', () => {
    const soft = (ms: number) => {
      const p = simulatedPacket(ms)
      return { volume: p.volume / 6, bands: p.bands.map((b) => b / 6) }
    }
    const loud = run(new AudioAnalyser(), 8, simulatedPacket)
    const hushed = run(new AudioAnalyser(), 8, soft)
    const peak = (frames: AudioFeatures[]) => Math.max(...frames.slice(-120).map((f) => f.bass))
    expect(peak(hushed)).toBeGreaterThan(peak(loud) * 0.8)
  })

  it('eases every feature, even for irregular claps', () => {
    const claps = [300, 720, 1100, 1900, 2150, 2400, 3600, 3980, 4200, 5400, 5650, 6800, 7050, 7300, 8500]
    const clapping = (ms: number) => {
      let since = Infinity
      for (const t of claps) if (ms >= t) since = Math.min(since, ms - t)
      const loud = Math.round(230 * Math.exp(-since / 90))
      return { volume: loud, bands: new Array(16).fill(loud) as number[] }
    }
    const keys = ['level', 'bass', 'mid', 'treble', 'beat', 'energy'] as const
    for (const source of [clapping, simulatedPacket]) {
      const frames = run(new AudioAnalyser(), 9.5, source)
      expect(Math.max(...frames.map((f) => f.beat))).toBeGreaterThan(0.6)
      for (const key of keys) {
        let step = 0
        let bend = 0
        for (let i = 2; i < frames.length; i++) {
          const now = frames[i][key] - frames[i - 1][key]
          const before = frames[i - 1][key] - frames[i - 2][key]
          step = Math.max(step, Math.abs(now))
          bend = Math.max(bend, Math.abs(now - before))
        }
        expect(step, key + ' step').toBeLessThan(0.12)
        expect(bend, key + ' bend').toBeLessThan(0.08)
      }
    }
  })

  it('falls most of the way back between hits two fifths of a second apart', () => {
    const hits = (ms: number) => {
      const loud = Math.round(230 * Math.exp(-(ms % 400) / 80))
      return { volume: loud, bands: new Array(16).fill(loud) as number[] }
    }
    const frames = run(new AudioAnalyser(), 8, hits).slice(-120)
    for (const key of ['bass', 'mid', 'treble', 'beat'] as const) {
      const values = frames.map((f) => f[key])
      expect(Math.min(...values), key).toBeLessThan(0.4 * Math.max(...values))
    }
  })

  it('fades out when the music stops and when packets stop', () => {
    const stopped = new AudioAnalyser()
    run(stopped, 5, simulatedPacket)
    const after = run(stopped, 8, () => quiet, 5000)
    expect(after[after.length - 1]).toBe(SILENT)

    const cut = new AudioAnalyser()
    run(cut, 5, simulatedPacket)
    const dropped = run(cut, 8, () => null, 5000)
    expect(dropped[30].bass).toBeLessThan(0.5)
    expect(dropped[dropped.length - 1]).toBe(SILENT)
  })
})
