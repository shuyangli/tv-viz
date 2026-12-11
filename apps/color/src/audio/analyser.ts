/** One reading from the microphone: overall volume and 16 frequency bands, low to high, each 0 to 255. */
export interface AudioPacket {
  readonly volume: number
  readonly bands: readonly number[]
}

/**
 * What the scenes react to. Every value is 0 when there is no sound, so silence leaves
 * the show unchanged, and every value eases in and out over several frames: none of them
 * jumps, however abrupt the sound.
 */
export interface AudioFeatures {
  /** 1 while sound is being heard, fading to 0 in silence. */
  readonly presence: number
  /** Loudness relative to the recent loudest, 0 to 1. */
  readonly level: number
  readonly bass: number
  readonly mid: number
  readonly treble: number
  /** Swells towards 1 over about a quarter of a second after a beat, then falls away over the next half second. */
  readonly beat: number
  /** Loudness averaged over a couple of seconds: how intense the music is, not its individual hits. */
  readonly energy: number
  /** Tempo of recent beats, or 0 when unknown. */
  readonly bpm: number
}

export const SILENT: AudioFeatures = { presence: 0, level: 0, bass: 0, mid: 0, treble: 0, beat: 0, energy: 0, bpm: 0 }

export const BAND_COUNT = 16
const BASS_END = 4
const MID_END = 10

/** Band groups are scaled by their own recent peak, so quiet and loud listening look alike. */
const PEAK_DECAY_SECONDS = 12
const PEAK_FLOOR = 0.06
const ATTACK_SECONDS = 0.07
const RELEASE_SECONDS = 0.45
/** A second low-pass after the attack and release, which rounds the corner where a hit starts. */
const EASE_SECONDS = 0.09
const BEAT_DECAY_SECONDS = 0.45
const BEAT_EASE_SECONDS = 0.09
/** Restores the height the two beat low-passes take off a pulse. */
const BEAT_GAIN = 1.6
const ENERGY_RISE_SECONDS = 1.0
const ENERGY_FALL_SECONDS = 2.2
/** A rise in the bass counts as a beat when it exceeds this multiple of the recent average rise. */
const BEAT_RATIO = 2.4
const BEAT_MIN_FLUX = 0.025
const BEAT_MIN_INTERVAL_MS = 260
const FLUX_MEAN_SECONDS = 1.5
const TEMPO_WINDOW_MS = 12000
const TEMPO_MIN_BEATS = 5
/** Packets normally arrive every 22 ms; after this long without one the last reading is stale. */
const STALE_MS = 400
const SILENCE_MS = 2500
const PRESENCE_SECONDS = 0.8

function approach(value: number, target: number, dtSeconds: number, seconds: number): number {
  return value + (target - value) * (1 - Math.exp(-dtSeconds / seconds))
}

function mean(values: readonly number[], from: number, to: number): number {
  let sum = 0
  for (let i = from; i < to; i++) sum += values[i] || 0
  return sum / ((to - from) * 255)
}

/** Follows one normalised quantity: up quickly, down slowly, with the corners rounded. */
class Follower {
  private peak = PEAK_FLOOR
  private target = 0
  private envelope = 0
  value = 0

  feed(raw: number, dtSeconds: number): void {
    this.peak = Math.max(raw, PEAK_FLOOR, this.peak * Math.exp(-dtSeconds / PEAK_DECAY_SECONDS))
    this.target = raw / this.peak
  }

  release(): void {
    this.target = 0
  }

  step(dtSeconds: number): void {
    this.envelope = approach(
      this.envelope,
      this.target,
      dtSeconds,
      this.target > this.envelope ? ATTACK_SECONDS : RELEASE_SECONDS,
    )
    this.value = approach(this.value, this.envelope, dtSeconds, EASE_SECONDS)
  }
}

/**
 * Turns microphone packets into smooth per-frame features. `push` runs as packets
 * arrive, `update` once per displayed frame; both take times in milliseconds on the
 * same clock.
 */
export class AudioAnalyser {
  private readonly level = new Follower()
  private readonly bass = new Follower()
  private readonly mid = new Follower()
  private readonly treble = new Follower()
  private previous: readonly number[] | null = null
  private fluxMean = 0
  private beatPulse = 0
  private beatEased = 0
  private beat = 0
  private energy = 0
  private presence = 0
  private lastPacketMs = -Infinity
  private lastSoundMs = -Infinity
  private beatTimes: number[] = []

  push(packet: AudioPacket, nowMs: number): void {
    const dt = Math.min(0.2, Math.max(0.005, (nowMs - this.lastPacketMs) / 1000))
    this.lastPacketMs = nowMs
    const bands = packet.bands
    this.level.feed(Math.min(1, Math.max(0, packet.volume / 255)), dt)
    this.bass.feed(mean(bands, 0, BASS_END), dt)
    this.mid.feed(mean(bands, BASS_END, MID_END), dt)
    this.treble.feed(mean(bands, MID_END, BAND_COUNT), dt)

    let flux = 0
    if (this.previous) {
      for (let i = 0; i < BASS_END; i++) flux += Math.max(0, (bands[i] || 0) - (this.previous[i] || 0))
      flux /= BASS_END * 255
    }
    this.previous = bands
    const isBeat =
      flux > Math.max(BEAT_MIN_FLUX, this.fluxMean * BEAT_RATIO) &&
      nowMs - (this.beatTimes.length ? this.beatTimes[this.beatTimes.length - 1] : -Infinity) > BEAT_MIN_INTERVAL_MS
    this.fluxMean = approach(this.fluxMean, flux, dt, FLUX_MEAN_SECONDS)
    if (isBeat) {
      this.beatPulse = 1
      this.beatTimes.push(nowMs)
    }
    if (packet.volume > 0 || flux > 0) this.lastSoundMs = nowMs
  }

  update(dtSeconds: number, nowMs: number): AudioFeatures {
    if (nowMs - this.lastPacketMs > STALE_MS) {
      this.level.release()
      this.bass.release()
      this.mid.release()
      this.treble.release()
    }
    this.level.step(dtSeconds)
    this.bass.step(dtSeconds)
    this.mid.step(dtSeconds)
    this.treble.step(dtSeconds)
    this.beatPulse *= Math.exp(-dtSeconds / BEAT_DECAY_SECONDS)
    this.beatEased = approach(this.beatEased, this.beatPulse, dtSeconds, BEAT_EASE_SECONDS)
    this.beat = approach(this.beat, this.beatEased, dtSeconds, BEAT_EASE_SECONDS)
    this.energy = approach(
      this.energy,
      this.level.value,
      dtSeconds,
      this.level.value > this.energy ? ENERGY_RISE_SECONDS : ENERGY_FALL_SECONDS,
    )
    this.presence = approach(this.presence, nowMs - this.lastSoundMs < SILENCE_MS ? 1 : 0, dtSeconds, PRESENCE_SECONDS)
    if (this.presence < 1e-3) return SILENT
    const p = this.presence
    return {
      presence: p,
      level: this.level.value * p,
      bass: this.bass.value * p,
      mid: this.mid.value * p,
      treble: this.treble.value * p,
      beat: Math.min(1, this.beat * BEAT_GAIN) * p,
      energy: this.energy * p,
      bpm: this.tempo(nowMs),
    }
  }

  /** Median interval between recent beats, as beats per minute. */
  private tempo(nowMs: number): number {
    while (this.beatTimes.length > 0 && nowMs - this.beatTimes[0] > TEMPO_WINDOW_MS) this.beatTimes.shift()
    if (this.beatTimes.length < TEMPO_MIN_BEATS) return 0
    const gaps: number[] = []
    for (let i = 1; i < this.beatTimes.length; i++) gaps.push(this.beatTimes[i] - this.beatTimes[i - 1])
    gaps.sort((a, b) => a - b)
    return 60000 / gaps[Math.floor(gaps.length / 2)]
  }
}
