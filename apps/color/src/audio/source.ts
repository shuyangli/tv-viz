import { BAND_COUNT, type AudioPacket } from './analyser'

interface ServiceBridge {
  onservicecallback: ((message: string) => void) | null
  call(uri: string, payload: string): void
  cancel?(): void
}

type BridgeConstructor = new () => ServiceBridge

const SERVICE_URI = 'luna://com.shuyangli.lightshow.audio/listen'
/** The service is restarted by a fresh call if it has gone quiet for this long. */
const RECONNECT_MS = 15000

type Listener = (packet: AudioPacket) => void

/**
 * Subscribes to the app's background service, which relays the WLED sound-sync packets
 * a web page cannot receive itself. The service has the WLED broadcast only while
 * someone is subscribed, so the subscription is dropped whenever the app is hidden.
 * Outside webOS there is no bridge and nothing happens.
 */
export function listenToMicrophone(onPacket: Listener): void {
  const scope = window as unknown as { WebOSServiceBridge?: BridgeConstructor; PalmServiceBridge?: BridgeConstructor }
  const Bridge = scope.WebOSServiceBridge || scope.PalmServiceBridge
  if (!Bridge) return
  let bridge: ServiceBridge | null = null
  let lastMessageMs = 0

  function disconnect(): void {
    if (bridge && bridge.cancel) bridge.cancel()
    bridge = null
  }

  function connect(): void {
    disconnect()
    lastMessageMs = Date.now()
    bridge = new Bridge!()
    bridge.onservicecallback = (message) => {
      lastMessageMs = Date.now()
      let reply: { v?: unknown; b?: unknown }
      try {
        reply = JSON.parse(message) as { v?: unknown; b?: unknown }
      } catch {
        return
      }
      if (typeof reply.v !== 'number' || !Array.isArray(reply.b)) return
      onPacket({ volume: reply.v, bands: reply.b as number[] })
    }
    bridge.call(SERVICE_URI, JSON.stringify({ subscribe: true }))
  }

  if (!document.hidden) connect()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) disconnect()
    else connect()
  })
  window.addEventListener('pagehide', disconnect)
  window.setInterval(() => {
    if (!document.hidden && Date.now() - lastMessageMs > RECONNECT_MS) connect()
  }, RECONNECT_MS)
}

const SIMULATED_PACKET_MS = 22
const SIMULATED_BEAT_MS = 500

/** A synthetic four-on-the-floor track at 120 BPM, for trying the scenes without a microphone (`?audio=sim`). */
export function simulateMicrophone(onPacket: Listener): void {
  const start = performance.now()
  window.setInterval(() => onPacket(simulatedPacket(performance.now() - start)), SIMULATED_PACKET_MS)
}

export function simulatedPacket(elapsedMs: number): AudioPacket {
  const sinceBeat = elapsedMs % SIMULATED_BEAT_MS
  const kick = Math.exp(-sinceBeat / 180)
  const hat = Math.exp(-((elapsedMs + SIMULATED_BEAT_MS / 2) % (SIMULATED_BEAT_MS / 2)) / 60)
  const pad = 0.45 + 0.25 * Math.sin(elapsedMs / 1700)
  const bands: number[] = []
  for (let i = 0; i < BAND_COUNT; i++) {
    const value = i < 4 ? 40 + 200 * kick : i < 10 ? 255 * pad * (0.6 + 0.4 * Math.sin(elapsedMs / 900 + i)) : 30 + 190 * hat
    bands.push(Math.round(Math.min(255, Math.max(0, value))))
  }
  return { volume: Math.round(90 + 140 * kick), bands }
}
