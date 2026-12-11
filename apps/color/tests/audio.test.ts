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
    for (let i = 1; i < frames.length; i++) if (frames[i].beat > frames[i - 1].beat + 0.3) rises++
    expect(rises).toBeGreaterThanOrEqual(9)
    expect(rises).toBeLessThanOrEqual(11)
  })

  it('keeps every feature within 0 to 1', () => {
    for (const f of run(new AudioAnalyser(), 6, simulatedPacket)) {
      for (const value of [f.presence, f.level, f.bass, f.mid, f.treble, f.beat]) {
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
