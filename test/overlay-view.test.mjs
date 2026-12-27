/**
 * dsh-mobile-flow — composer-overlay view guard test.
 *
 * DSH 0.4 removed `data-conversation-composer-overlay`: a View that owns the
 * composer overlay now extends under the composer with a negative end margin
 * driven by `--dsh-composer-height`. The mobile in-flow rules must stay off
 * for such views, while ordinary in-flow views (Chat, blank/hero) get the
 * plugin-owned `data-mobile-in-flow-view` marker.
 *
 * Runs the real shipped `lib/client.js` in jsdom against a synthetic
 * conversation scrollport. `getComputedStyle` is stubbed to model the 0.4
 * contract (negative margin only while our `--dsh-composer-height: 0px`
 * override is not active), so a guard that forgets to drop the marker before
 * probing would fail this test.
 *
 *   node test/overlay-view.test.mjs
 */
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

const PLUGIN = new URL('../lib/client.js', import.meta.url).pathname

const dom = new JSDOM(`<!doctype html><html><head></head><body>
  <div data-conversation-scroll>
    <div data-slot="conversation.session">
      <div data-slot="conversation.view">
        <div data-plugin="@deepseek-ai/dsh-client-ui-chat"><div id="chat-root"></div></div>
      </div>
    </div>
    <div data-composer-seat></div>
  </div>
</body></html>`, { url: 'http://127.0.0.1:3080/', pretendToBeVisual: true })

const { window } = dom
const { document } = window

window.matchMedia = query => ({
  matches: /max-width:\s*720px/.test(query),
  media: query,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
})
window.ResizeObserver = class {
  constructor(callback) { this.callback = callback }
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.requestAnimationFrame = fn => window.setTimeout(() => fn(Date.now()), 0)
window.cancelAnimationFrame = id => window.clearTimeout(id)

const seat = document.querySelector('[data-composer-seat]')
Object.defineProperty(seat, 'offsetHeight', { get: () => 130 })

/* Model the 0.4 contract: an overlay view root computes a negative bottom
   margin from the real --dsh-composer-height, but 0 while our in-flow marker
   is active (because that marker zeroes --dsh-composer-height). */
const overlayRoots = new WeakSet()
const originalGetComputedStyle = window.getComputedStyle.bind(window)
window.getComputedStyle = (el, pseudo) => {
  if (el !== null && overlayRoots.has(el)) {
    const scroller = el.closest('[data-conversation-scroll]')
    return { marginBottom: scroller !== null && scroller.hasAttribute('data-mobile-in-flow-view') ? '0px' : '-130px' }
  }
  return originalGetComputedStyle(el, pseudo)
}

window.__ModuleLoader__ = { load: registration => { window.__registration = registration } }
globalThis.window = window
globalThis.document = document
globalThis.HTMLElement = window.HTMLElement
globalThis.ResizeObserver = window.ResizeObserver
globalThis.MutationObserver = window.MutationObserver
globalThis.requestAnimationFrame = window.requestAnimationFrame
globalThis.cancelAnimationFrame = window.cancelAnimationFrame

const failures = []
const check = (name, ok, detail) => {
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(name)
}
const wait = () => new Promise(resolve => setTimeout(resolve, 30))

window.eval(readFileSync(PLUGIN, 'utf8'))
const plugin = window.__registration.factory(name => {
  if (name === 'react') return { createElement: () => null, useState: value => [value, () => {}], useEffect: () => {}, useRef: value => ({ current: value }) }
  throw new Error(`unexpected require: ${name}`)
})

const components = new Map()
const slots = {
  inject: (key, cb) => { cb(); return () => {} },
  register: (spec, Comp) => { components.set(spec.name, Comp); return { spec } },
}
const disposers = []
const ctx = {
  get: name => name === 'slots' ? slots : undefined,
  effect: fn => { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); return dispose },
}

const scroller = document.querySelector('[data-conversation-scroll]')
const viewSlot = document.querySelector('[data-slot="conversation.view"]')
function mountView(options) {
  const entry = document.createElement('div')
  entry.setAttribute('data-plugin', options.plugin)
  const root = document.createElement('div')
  if (options.legacy) root.setAttribute('data-conversation-composer-overlay', '')
  if (options.overlay) overlayRoots.add(root)
  entry.append(root)
  viewSlot.replaceChildren(entry)
}

plugin.apply(ctx)
const styleTag = document.querySelector('style[data-plugin="dsh-mobile-flow"]')

check('plugin registered the layout and takeover style sheet', styleTag !== null)
check('style guards the in-flow rules with the plugin marker',
  styleTag !== null
    && styleTag.textContent.includes('[data-conversation-scroll][data-mobile-in-flow-view] > [data-composer-seat]')
    && styleTag.textContent.includes('[data-conversation-scroll][data-mobile-in-flow-view] {')
    && !styleTag.textContent.includes('data-conversation-composer-overlay'))
check('initial Chat view is marked in-flow', scroller.hasAttribute('data-mobile-in-flow-view'))

mountView({ plugin: '@deepseek-ai/dsh-client-ui-trajectory', overlay: true })
await wait()
check('0.4 negative-margin overlay view clears the in-flow marker', !scroller.hasAttribute('data-mobile-in-flow-view'))

mountView({ plugin: '@deepseek-ai/dsh-client-ui-chat' })
await wait()
check('switching back to Chat restores the in-flow marker', scroller.hasAttribute('data-mobile-in-flow-view'))

mountView({ plugin: '@deepseek-ai/dsh-client-ui-trajectory', legacy: true })
await wait()
check('legacy 0.3 overlay attribute still clears the in-flow marker', !scroller.hasAttribute('data-mobile-in-flow-view'))

mountView({ plugin: '@deepseek-ai/dsh-client-ui-chat' })
await wait()
check('Chat after legacy overlay is marked in-flow again', scroller.hasAttribute('data-mobile-in-flow-view'))

for (const dispose of disposers) dispose()
check('dispose removes the in-flow marker and style sheet',
  !scroller.hasAttribute('data-mobile-in-flow-view') && !document.querySelector('style[data-plugin="dsh-mobile-flow"]'))

mountView({ plugin: '@deepseek-ai/dsh-client-ui-trajectory', overlay: true })
await wait()
check('disposed guard no longer touches the scrollport', !scroller.hasAttribute('data-mobile-in-flow-view'))

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log('\n==== ALL CHECKS PASSED ====')
