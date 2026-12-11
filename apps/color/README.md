# tv-light-show

Ambient psychedelic light show for LG webOS TVs. Built for the LG CX (webOS 5.x, Chromium 68).

Five full-screen scenes in the spirit of a 1960s liquid light show, each a single fragment
shader that never repeats and never holds still:

| Scene | What it is |
| --- | --- |
| Liquid Light | Oil-and-water projector blobs that merge, split and swirl |
| Mandala | A breathing kaleidoscope of counter-rotating petal rings |
| Wormhole | An endless flight down a twisting op-art tunnel |
| Echo Chamber | Analog video feedback: recursive trails of rainbow light |
| Fillmore | A concert poster come alive in flat, vibrating bands of ink |

Scenes only change when you press ◀ ▶. There is no static UI, so it is safe to leave on
an OLED.

## Remote

| Key | Action |
| --- | --- |
| ◀ ▶ | Previous / next scene (scenes never change on their own) |
| ▲ ▼ | Faster / slower |
| Red, Green, Yellow, Blue | Pick a palette: Rainbow, Acid, Sunshine, Blacklight |
| Play / Pause | Pause |
| OK | Show or hide the info overlay |
| Back | Exit |

## Music

With music playing in the room the scenes move with it: blobs and rings swell with the
bass, the picture punches in slightly and motion surges on each beat, and colours turn
faster as the mid-range fills. In silence the show is exactly what it is without a
microphone. OK shows `♪` and the detected tempo while it is listening.

The TV offers apps no microphone, so the sound comes from a [WLED](https://kno.wled.ge)
device with a mic on the same network:

- In WLED, under *Config → Usermods → AudioReactive*, enable it and set *Sync → Mode* to
  *Send*. Stock ESP32 builds of WLED include this; no custom firmware is needed.
- Set `WLED_HOST` in `apps/color/service/audio.js` to the device's address. The app
  switches the usermod on while the show is on screen and off when it is closed or
  hidden, so the WLED is not listening and broadcasting the rest of the time. The switch
  is not saved on the WLED: after a power cycle it broadcasts until the show next closes.
- WLED multicasts a small packet about 45 times a second (239.0.0.1:11988). A web page
  cannot receive UDP, so the app ships a background service (`apps/color/service`) that
  does and passes volume and 16 frequency bands to the page.
- Wi-Fi access points hold multicast back for sleeping clients, which delivers these
  packets in bursts a third of a second apart. Turn on the access point's
  multicast-to-unicast conversion (UniFi: *Multicast to Unicast* on the WiFi network), or
  wire the TV.

Pressing OK a second time while the info is showing opens a sound meter (OK again closes
it; `0` on the remote or `m` on a keyboard toggles it directly, and `?meter=1` starts with
it open). It shows the 16 bands and volume as the microphone reports them, the values the
scenes receive, what those are doing to speed, zoom and brightness, and the last six
seconds of bass, mid, treble and beat with a mark at each detected beat.

`apps/color/src/audio/analyser.ts` turns the packets into what scenes receive: bass, mid
and treble scaled to the recent loudest so quiet and loud listening look alike, a beat
pulse found from sudden rises in the bass, and a tempo. `?audio=sim` on the dev URL (and
`--audio sim` for `npm run shot`) feeds a synthetic 120 BPM track for working without a
microphone.

## Develop

From the repo root, `npm run dev:color` serves this app. `?scene=ID|N&t=SECONDS&palette=N`
on the dev URL jumps straight into a scene, and `?res=F` pins the render resolution to a
fraction of the viewport instead of letting it adapt (`window.__pins.res` does the same
at runtime). OK shows the render resolution and the frame time against its baseline.

`npm run shot -- --scene liquid --t 0,30,90 --palette 1 --out shots` screenshots a scene
in headless Chrome with software GL and prints the shader log if it fails to compile.

## Adding a scene

A scene is one object in `apps/color/src/viz/` (see `apps/color/src/viz/types.ts`), listed in `apps/color/src/viz/index.ts`:
a GLSL ES 1.00 fragment that defines `vec3 viz(vec2 p, vec2 uv)`, and a `uniforms(time, dt)`
function that feeds it. The prelude in `apps/color/src/viz/glsl.ts` supplies `palette(t)`, which
follows the colour keys and drifts slowly on its own. Time reaches a shader only through
uniforms computed in JavaScript, wrapped there so they stay exact however long the show
runs. `uniforms` also receives what the microphone hears, all zeros in silence. A scene
that sets `feedback` can read its own previous frame through `u_prev`.

## Why it is built this way

- **Chromium 68** means no OffscreenCanvas, no optional chaining, and no `Array.flat`.
  The build targets `chrome68` and TypeScript's lib is pinned to ES2018.
- webOS loads apps from `file://`, which rejects `<script type="module">`. The build
  emits a single classic IIFE and swaps `type="module"` for `defer`.
- Rendering is WebGL1. Each frame the scene shader draws into an offscreen target, and a
  one-tap present pass copies it to a canvas of the same size, dissolving from the last
  frame of the previous scene after a scene change and adding a little noise against
  banding. The canvas is smaller than the panel and the compositor scales it up for
  free; a present pass at 1080p is the dearest per-pixel work there is on the CX's
  Mali-G51.
- A budget controller steers one knob, pixels shaded per frame, from frame intervals
  measured relative to a baseline taken at 640×360. The baseline matters because the TV
  does not always present at 60 Hz: with the panel in a 50 Hz mode, one frame in five is
  late before any work is done, and a controller aiming at 16.7 ms collapses. Growth is a
  probe with exponential back-off after failures, reset whenever the scene changes;
  shrinking while already at the minimum re-measures the baseline. The renderer snaps the
  budget to a few resolution steps between a third of the viewport and all of it, so the
  frame rate holds and a heavier scene is softer rather than slower.
- Scenes are written to a per-pixel cost budget (a few dozen transcendental calls, short
  constant loops, no texture taps outside the feedback scene) and keep everything that
  does not vary per pixel in JavaScript.
