import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vitest/config'

/** The oldest target, the LG CX, ships webOS 5.x, whose web engine is Chromium 68. */
const WEBOS_CHROMIUM_TARGET = 'chrome68'

const REPO = dirname(fileURLToPath(import.meta.url))
const APPS = ['fractal', 'color']
/** Which app under apps/ to serve or build. */
const APP = process.env.APP || 'color'
if (APPS.indexOf(APP) < 0) throw new Error('APP must be one of: ' + APPS.join(', '))

/**
 * webOS loads apps from file://, where Chromium refuses module scripts as a CORS
 * violation. The IIFE build needs no module semantics, so turn the module script
 * into a classic deferred script. `defer` keeps the DOM-ready ordering that module
 * scripts had implicitly.
 */
function classicDeferredScript(): Plugin {
  return {
    name: 'webos-classic-deferred-script',
    enforce: 'post',
    apply: 'build',
    transformIndexHtml(html) {
      return html
        .replace(/\s+type="module"/g, ' defer')
        .replace(/\s+crossorigin/g, '')
    },
  }
}

export default defineConfig({
  root: resolve(REPO, 'apps', APP),
  base: './',
  plugins: [classicDeferredScript()],
  build: {
    target: WEBOS_CHROMIUM_TARGET,
    outDir: resolve(REPO, 'dist', APP),
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    assetsDir: '.',
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'app.js',
        assetFileNames: '[name][extname]',
      },
    },
  },
  test: {
    root: REPO,
    environment: 'node',
    include: ['apps/*/tests/**/*.test.ts'],
  },
})
