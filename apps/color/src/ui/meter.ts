import { BAND_COUNT, type AudioFeatures, type AudioPacket } from '../audio/analyser'

export interface MeterReading {
  readonly packet: AudioPacket | null
  readonly features: AudioFeatures
  readonly packetCount: number
  readonly beatCount: number
  /** What the features are doing to the picture, as short labelled values. */
  readonly outputs: readonly string[]
}

const WIDTH = 960
const HEIGHT = 500
const PAD = 22
const FONT = "px 'LG Smart UI', 'Helvetica Neue', Helvetica, Arial, sans-serif"
const TEXT = '#f2f4f8'
const DIM = 'rgba(242, 244, 248, 0.55)'
const TRACK = 'rgba(255, 255, 255, 0.12)'
const BASS = '#ff6b5e'
const MID = '#5fd38a'
const TREBLE = '#5aa9ff'
const BEAT = '#ffd84d'
const NEUTRAL = '#d7dbe6'
const BASS_END = 4
const MID_END = 10
const HISTORY_MS = 6000
const RATE_WINDOW_MS = 1000

const ROWS: readonly (readonly [keyof AudioFeatures, string, string])[] = [
  ['presence', 'hearing', NEUTRAL],
  ['level', 'level', NEUTRAL],
  ['energy', 'energy', NEUTRAL],
  ['bass', 'bass', BASS],
  ['mid', 'mid', MID],
  ['treble', 'treble', TREBLE],
  ['beat', 'beat', BEAT],
]
const TRACES: readonly (readonly [keyof AudioFeatures, string])[] = [
  ['treble', TREBLE],
  ['mid', MID],
  ['bass', BASS],
  ['beat', BEAT],
]

/**
 * Debug panel: the 16 frequency bands and volume as the microphone reports them, the
 * features the scenes receive, and the last few seconds of those features.
 */
export class AudioMeter {
  private readonly context: CanvasRenderingContext2D | null
  private readonly history: AudioFeatures[] = []
  private readonly beatFrames: boolean[] = []
  private readonly times: number[] = []
  private lastBeatCount = 0
  private rateStartMs = 0
  private rateStartCount = 0
  private packetsPerSecond = 0

  constructor(private readonly canvas: HTMLCanvasElement) {
    canvas.width = WIDTH
    canvas.height = HEIGHT
    this.context = canvas.getContext('2d')
  }

  get visible(): boolean {
    return this.canvas.classList.contains('visible')
  }

  show(): void {
    this.canvas.classList.add('visible')
  }

  hide(): void {
    this.canvas.classList.remove('visible')
  }

  toggle(): void {
    if (this.visible) this.hide()
    else this.show()
  }

  /** Call once per frame; draws only while visible, but always keeps the history current. */
  update(reading: MeterReading, nowMs: number): void {
    this.history.push(reading.features)
    this.beatFrames.push(reading.beatCount !== this.lastBeatCount)
    this.lastBeatCount = reading.beatCount
    this.times.push(nowMs)
    while (nowMs - this.times[0] > HISTORY_MS) {
      this.history.shift()
      this.beatFrames.shift()
      this.times.shift()
    }
    if (nowMs - this.rateStartMs >= RATE_WINDOW_MS) {
      this.packetsPerSecond = ((reading.packetCount - this.rateStartCount) * 1000) / (nowMs - this.rateStartMs)
      this.rateStartMs = nowMs
      this.rateStartCount = reading.packetCount
    }
    if (this.visible && this.context) this.draw(this.context, reading)
  }

  private draw(g: CanvasRenderingContext2D, reading: MeterReading): void {
    const f = reading.features
    g.clearRect(0, 0, WIDTH, HEIGHT)
    g.fillStyle = 'rgba(8, 10, 16, 0.72)'
    g.fillRect(0, 0, WIDTH, HEIGHT)
    g.textBaseline = 'middle'

    g.font = '600 24' + FONT
    g.fillStyle = TEXT
    g.textAlign = 'left'
    g.fillText('Sound', PAD, 30)
    g.font = '20' + FONT
    g.fillStyle = DIM
    const status =
      Math.round(this.packetsPerSecond) +
      ' packets/s  ·  ' +
      (f.bpm > 0 ? Math.round(f.bpm) + ' BPM' : 'no tempo') +
      '  ·  ' +
      reading.beatCount +
      ' beats'
    g.fillText(reading.packet ? status : 'no packets from the microphone yet', PAD + 90, 31)

    this.drawBands(g, reading.packet)
    this.drawFeatures(g, f)
    this.drawHistory(g, reading.outputs)
  }

  private drawBands(g: CanvasRenderingContext2D, packet: AudioPacket | null): void {
    const top = 60
    const height = 170
    const barWidth = 20
    const step = 25
    g.font = '18' + FONT
    g.textAlign = 'center'
    for (let i = 0; i <= BAND_COUNT; i++) {
      const isVolume = i === BAND_COUNT
      const x = PAD + i * step + (isVolume ? 18 : 0)
      const raw = packet ? (isVolume ? packet.volume : packet.bands[i] || 0) : 0
      const h = (Math.min(255, Math.max(0, raw)) / 255) * height
      g.fillStyle = TRACK
      g.fillRect(x, top, barWidth, height)
      g.fillStyle = isVolume ? NEUTRAL : i < BASS_END ? BASS : i < MID_END ? MID : TREBLE
      g.fillRect(x, top + height - h, barWidth, h)
    }
    const labelY = top + height + 18
    g.fillStyle = BASS
    g.fillText('bass', PAD + step * 2 - 2, labelY)
    g.fillStyle = MID
    g.fillText('mid', PAD + step * 7 - 2, labelY)
    g.fillStyle = TREBLE
    g.fillText('treble', PAD + step * 13 - 2, labelY)
    g.fillStyle = NEUTRAL
    g.fillText('vol', PAD + step * BAND_COUNT + 28, labelY)
  }

  private drawFeatures(g: CanvasRenderingContext2D, f: AudioFeatures): void {
    const left = 500
    const barLeft = left + 96
    const barWidth = 270
    const top = 62
    const rowHeight = 27
    g.font = '19' + FONT
    for (let i = 0; i < ROWS.length; i++) {
      const value = f[ROWS[i][0]]
      const y = top + i * rowHeight
      g.textAlign = 'left'
      g.fillStyle = ROWS[i][2]
      g.fillText(ROWS[i][1], left, y + 9)
      g.fillStyle = TRACK
      g.fillRect(barLeft, y, barWidth, 18)
      g.fillStyle = ROWS[i][2]
      g.fillRect(barLeft, y, barWidth * Math.min(1, Math.max(0, value)), 18)
      g.textAlign = 'right'
      g.fillStyle = TEXT
      g.fillText(value.toFixed(2), WIDTH - PAD, y + 9)
    }
  }

  private drawHistory(g: CanvasRenderingContext2D, outputs: readonly string[]): void {
    const top = 300
    const height = 170
    const width = WIDTH - PAD * 2
    g.font = '20' + FONT
    g.textAlign = 'left'
    g.fillStyle = TEXT
    g.fillText(outputs.join('   ·   '), PAD, top - 22)
    g.fillStyle = TRACK
    g.fillRect(PAD, top, width, height)

    const count = this.history.length
    const now = this.times[count - 1]
    const xAt = (i: number): number => PAD + width - ((now - this.times[i]) * width) / HISTORY_MS
    g.fillStyle = 'rgba(255, 216, 77, 0.35)'
    for (let i = 0; i < count; i++) if (this.beatFrames[i]) g.fillRect(xAt(i) - 1, top, 2, height)
    g.lineWidth = 2.5
    g.lineJoin = 'round'
    for (const [key, colour] of TRACES) {
      g.strokeStyle = colour
      g.beginPath()
      for (let i = 0; i < count; i++) {
        const y = top + height - 2 - Math.min(1, Math.max(0, this.history[i][key])) * (height - 4)
        if (i === 0) g.moveTo(xAt(i), y)
        else g.lineTo(xAt(i), y)
      }
      g.stroke()
    }
    g.font = '17' + FONT
    g.fillStyle = DIM
    g.textAlign = 'left'
    g.fillText('6 s ago', PAD + 6, top + height + 15)
    g.textAlign = 'right'
    g.fillText('now', PAD + width - 6, top + height + 15)
  }
}
