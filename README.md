# tv-viz

Ambient visualizers for LG webOS TVs, built for the LG CX (webOS 5.x, Chromium 68). Two
apps live here and install side by side:

| App | What it is | Details |
| --- | --- | --- |
| `fractal` | Endless zooms into the Mandelbrot set and its relatives | [apps/fractal](apps/fractal/README.md) |
| `color` | A psychedelic light show: five 1960s-style shader scenes | [apps/color](apps/color/README.md) |

Neither has static UI, so both are safe to leave on an OLED.

## Develop

```bash
npm install
npm run dev:fractal   # or dev:color; desktop preview, remote keys on the keyboard (Esc, arrows, space, r/g/y/b)
npm test
npm run build         # dist/fractal and dist/color, ready for webOS
```

`APP=fractal|color` selects the app for any other Vite command.

## Deploy to a TV

On the TV, install **Developer Mode** from the LG Content Store, sign in with an LG
developer account and turn on *Dev Mode Status*. Then:

```bash
./deploy.sh fractal
./deploy.sh color
```

That finds the TV, opens the ssh tunnel the webOS CLI needs, builds the app, packages the
`.ipk`, installs it and launches it. Two TVs are pre-configured, the CX (`cx`) and the W6
(`w6`); with both on, name one: `./deploy.sh color w6`. `TV_PASSPHRASE=` supplies the key
passphrase shown in the Developer Mode app instead of typing it, and is required the
first time a TV is used, along with *Key Server* switched on in that app. `TV_IP=`
overrides a TV's address. Developer Mode sessions expire after 50 hours unless you extend
them in the app.
