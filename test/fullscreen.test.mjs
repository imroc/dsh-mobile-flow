/**
 * dsh-mobile-flow — browser auto-fullscreen & panel fullscreen toggle tests.
 *
 * Runs each scenario in its own child process with a fresh JSDOM + strict
 * Fullscreen API mock: requestFullscreen() rejects with NotAllowedError unless
 * called synchronously inside a user-activation event dispatch (async setTimeout
 * callbacks see userActivation=false, just like real browsers).
 *
 *   node test/fullscreen.test.mjs
 */
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { JSDOM } from 'jsdom'

const PLUGIN = new URL('../lib/client.js', import.meta.url).pathname
const SCENARIOS = [
  'touch-auto-first-tap',
  'manual-exit-no-retrap',
  'keyboard-popup-exit-can-rearm',
  'ineffective-auto-backs-out',
  'desktop-default-off-and-overrides',
  'footer-button-toggle-and-cleanup',
]

const scenario = process.argv[2]
if (!scenario) {
  let failed = 0
  for (const name of SCENARIOS) {
    const r = spawnSync(process.execPath, [import.meta.filename, name], { encoding: 'utf8' })
    process.stdout.write(r.stdout || '')
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) failed++
  }
  if (failed > 0) { console.error(`FAILED: ${failed} scenario(s)`); process.exit(1) }
  console.log('==== ALL CHECKS PASSED ====')
  process.exit(0)
}

const failures = []
const check = (name, ok, detail) => {
  console.log(`${ok ? '  ✅' : '  ❌'} [${scenario}] ${name}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(name)
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

const dom = new JSDOM(`<!doctype html><html><head></head><body>
  <div id="overlay-root"></div>
  <button id="ordinary-btn" type="button">普通页面按钮</button>
  <input id="text-field" type="text" />
</body></html>`, {
  url: scenario === 'desktop-default-off-and-overrides' ? 'http://127.0.0.1:3080/?dsh-mobile-fullscreen=1' : 'http://127.0.0.1:3080/',
  pretendToBeVisual: true,
})
const { window } = dom
const { document } = window

let narrow = scenario !== 'desktop-default-off-and-overrides'
let touch = narrow
window.matchMedia = query => ({
  matches: /max-width:\s*720px/.test(query) ? narrow : (/any-pointer:\s*coarse/.test(query) ? touch : false),
  media: query,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
})
Object.defineProperty(window.navigator, 'maxTouchPoints', { get: () => (touch ? 5 : 0), configurable: true })
window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
window.requestAnimationFrame = fn => window.setTimeout(() => fn(Date.now()), 0)
window.cancelAnimationFrame = id => window.clearTimeout(id)

/* Strict Fullscreen API + transient user-activation mock */
let userActivation = false
let fsEl = null
let innerH = 706
let screenH = 844
let hidesChrome = true
let fsCalls = []
let exitCalls = 0

Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => innerH })
Object.defineProperty(window.screen, 'height', { configurable: true, get: () => screenH })
Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl })

function notAllowedErr() {
  try { return new window.DOMException('API can only be initiated by a user gesture.', 'NotAllowedError') }
  catch { const e = new Error('NotAllowedError'); e.name = 'NotAllowedError'; return e }
}

document.documentElement.requestFullscreen = function (opts) {
  fsCalls.push({ tag: this.tagName, activation: userActivation, opts })
  if (!userActivation) return Promise.reject(notAllowedErr())
  fsEl = document.documentElement
  if (hidesChrome) innerH = screenH
  document.dispatchEvent(new window.Event('fullscreenchange'))
  return Promise.resolve()
}
document.exitFullscreen = function () {
  exitCalls++
  fsEl = null
  innerH = 706
  document.dispatchEvent(new window.Event('fullscreenchange'))
  return Promise.resolve()
}

function withGesture(fn) {
  userActivation = true
  try { fn() } finally { userActivation = false }
}

window.__ModuleLoader__ = { load: registration => { window.__registration = registration } }
globalThis.window = window
globalThis.document = document
globalThis.HTMLElement = window.HTMLElement
globalThis.CustomEvent = window.CustomEvent
globalThis.MutationObserver = window.MutationObserver
globalThis.ResizeObserver = window.ResizeObserver
globalThis.requestAnimationFrame = window.requestAnimationFrame
globalThis.cancelAnimationFrame = window.cancelAnimationFrame
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { createRoot } = await import('react-dom/client')
const act = React.act || (await import('react-dom/test-utils')).act

window.eval(readFileSync(PLUGIN, 'utf8'))
const plugin = window.__registration.factory(name => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
})

function makeStore(initial) {
  const listeners = new Set()
  let snap = initial
  return {
    getSnapshot: () => snap,
    subscribe: cb => { listeners.add(cb); return () => listeners.delete(cb) },
  }
}
let currentId = 'sA'
const listState = {
  ids: ['sA', 'sB'],
  byId: {
    sA: { id: 'sA', title: '会话A', cwd: '/work/a', updatedAt: Date.now() - 10000, running: false, blank: false, retainedBy: { mainView: 1 } },
    sB: { id: 'sB', title: '会话B', cwd: '/work/b', updatedAt: Date.now() - 20000, running: true, blank: false, retainedBy: { mainView: 0 } },
  },
  phase: 'ready',
}
const listStore = makeStore(listState)
const wsStore = makeStore({ items: [], pinnedSessionIds: [], archivedSessionIds: [], phase: 'ready' })
const statusStore = makeStore(new Map())
const opened = []
const components = new Map()
const slots = {
  inject: (key, cb) => { cb(); return () => {} },
  register: (spec, Comp) => { components.set(spec.id || spec.name, Comp); return () => {} },
}
const disposers = []
const services = {
  slots,
  sessions: { list: listStore, refresh: () => Promise.resolve() },
  workspaces: { list: wsStore },
  'uiSession:sessionStatus': statusStore,
  uiWorkspace: {
    openSession(id) { opened.push(id); currentId = id },
    startSession() {},
    selection: { getSnapshot: () => ({ sessionId: currentId }) },
  },
}
const ctx = new Proxy({
  effect: fn => { const d = fn(); if (typeof d === 'function') disposers.push(d); return d },
}, {
  get(target, prop, receiver) {
    if (prop === 'get') return name => (Object.prototype.hasOwnProperty.call(services, name) ? services[name] : undefined)
    if (Object.prototype.hasOwnProperty.call(target, prop)) return Reflect.get(target, prop, receiver)
    throw new Error(`cannot get property "${String(prop)}" without inject`)
  },
})

plugin.apply(ctx)
const Switcher = components.get('session-switcher')
const root = createRoot(document.getElementById('overlay-root'))
await act(async () => { root.render(React.createElement(Switcher, {})) })

const q = sel => document.querySelector(sel)
let btnClicks = 0
const ordinaryBtn = document.getElementById('ordinary-btn')
ordinaryBtn.addEventListener('click', () => { btnClicks++ })
const fsMgr = window.__dmfFsManager

async function tapTarget(el) {
  await act(async () => {
    withGesture(() => {
      const r = el.getBoundingClientRect()
      const mk = t => { const e = new window.MouseEvent(t, { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5, button: 0 }); e.pointerId = 1; return e }
      el.dispatchEvent(mk('pointerdown'))
      el.dispatchEvent(mk('pointerup'))
      el.dispatchEvent(mk('click'))
    })
  })
  await act(async () => { await sleep(15) })
}
async function clickPlain(el) {
  await act(async () => {
    withGesture(() => { el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })) })
  })
  await act(async () => { await sleep(15) })
}

try {
  if (scenario === 'touch-auto-first-tap') {
    check('manager started and autoEnabled on touch/narrow', !!fsMgr && fsMgr.autoEnabled() === true)
    check('never calls requestFullscreen on page load without gesture', fsCalls.length === 0)

    await tapTarget(ordinaryBtn)
    await act(async () => { await sleep(20) })
    check('first user tap enters fullscreen on <html> and still performs the button normal action',
      fsEl === document.documentElement && btnClicks === 1 && fsCalls.every(c => c.tag === 'HTML' && c.activation === true),
      `fsCalls=${fsCalls.length} btnClicks=${btnClicks}`)
    check('requestFullscreen asked navigationUI hide on documentElement',
      fsCalls[0]?.opts && fsCalls[0].opts.navigationUI === 'hide', JSON.stringify(fsCalls[0]?.opts))
    await act(async () => { await sleep(500) })
    check('after chrome-hide verification (innerHeight 706 -> 844) stays fullscreen',
      fsEl === document.documentElement && window.innerHeight === 844 && fsMgr.getDiag().nativeChromeHidden === true)
    const callsBefore2nd = fsCalls.length
    await tapTarget(ordinaryBtn)
    check('subsequent taps while fullscreen do not call requestFullscreen again', fsCalls.length === callsBefore2nd)
  }

  if (scenario === 'manual-exit-no-retrap') {
    await tapTarget(ordinaryBtn)
    await act(async () => { await sleep(500) })
    check('entered fullscreen first', fsEl === document.documentElement)
    // Simulate user swiping back (system back) to leave fullscreen while reading
    await act(async () => {
      fsEl = null; innerH = 706
      document.dispatchEvent(new window.Event('fullscreenchange'))
    })
    check('manual exit observed -> manualExitDone flag set', fsMgr.getDiag().manualExitDone === true)
    const before = fsCalls.length
    await tapTarget(ordinaryBtn)
    await tapTarget(ordinaryBtn)
    check('after deliberate exit, further taps NEVER force user back into fullscreen',
      fsEl === null && fsCalls.length === before && btnClicks === 3)
  }

  if (scenario === 'keyboard-popup-exit-can-rearm') {
    await tapTarget(ordinaryBtn)
    await act(async () => { await sleep(500) })
    check('entered fullscreen', fsEl === document.documentElement)
    const input = document.getElementById('text-field')
    await act(async () => { input.focus() })
    await act(async () => {
      fsEl = null; innerH = 706 // browser dropped fullscreen because soft keyboard popped up
      document.dispatchEvent(new window.Event('fullscreenchange'))
    })
    check('exit while input focused (soft keyboard) is NOT treated as deliberate manual exit',
      fsMgr.getDiag().manualExitDone === false)
    const before = fsCalls.length
    await act(async () => { input.blur() })
    await tapTarget(ordinaryBtn)
    check('next tap after keyboard closes automatically restores fullscreen', fsEl === document.documentElement && fsCalls.length === before + 1)
  }

  if (scenario === 'ineffective-auto-backs-out') {
    hidesChrome = false // browser enters DOM fullscreen but does NOT hide address bar / toolbar
    await tapTarget(ordinaryBtn)
    await act(async () => { await sleep(20) })
    check('auto attempt did enter fullscreen DOM state', fsEl === document.documentElement)
    await act(async () => { await sleep(520) })
    check('innerHeight did not grow -> plugin auto-exits so user is never stuck in useless fullscreen',
      fsEl === null && exitCalls === 1 && window.innerHeight === 706)
    check('ineffective auto-fullscreen is remembered for this tab session',
      fsMgr.getDiag().ineffective === true && window.sessionStorage.getItem('dsh-mobile-flow:fs-ineffective') === '1')
    const before = fsCalls.length
    await tapTarget(ordinaryBtn)
    check('further taps do not keep nagging with ineffective fullscreen', fsCalls.length === before && fsEl === null)

    // Explicit manual button in panel footer still works and never auto-reverts
    await tapTarget(q('[data-dmf-fab]'))
    const fsBtn = q('[data-dmf-action="toggle-fullscreen"]')
    check('panel footer offers manual fullscreen button even after ineffective auto attempt', fsBtn !== null)
    await clickPlain(fsBtn)
    await act(async () => { await sleep(520) })
    check('manual footer button enters fullscreen, closes sheet, and never auto-reverts on small innerHeight',
      fsEl === document.documentElement && q('[data-dmf-sheet]') === null && fsMgr.getDiag().ineffective === false)
  }

  if (scenario === 'desktop-default-off-and-overrides') {
    // URL had ?dsh-mobile-fullscreen=1 on desktop for this branch only in sub-check 3; test default first via localStorage/URL clean:
    window.history.replaceState(null, '', 'http://127.0.0.1:3080/')
    check('desktop mouse autoEnabled defaults to false', fsMgr.autoEnabled() === false)
    await clickPlain(ordinaryBtn)
    check('desktop mouse clicks do NOT unexpectedly fullscreen', fsCalls.length === 0)

    window.localStorage.setItem('dsh-mobile-flow:auto-fullscreen', 'on')
    await clickPlain(ordinaryBtn)
    check('explicit localStorage "on" opts desktop into auto-fullscreen', fsEl === document.documentElement && fsCalls.length > 0)
    window.localStorage.removeItem('dsh-mobile-flow:auto-fullscreen')

    // Switch to narrow/touch and verify URL ?dsh-mobile-fullscreen=off disables it
    await act(async () => {
      fsEl = null; innerH = 706; document.dispatchEvent(new window.Event('fullscreenchange'))
    })
    window.history.replaceState(null, '', 'http://127.0.0.1:3080/?dsh-mobile-fullscreen=off')
    narrow = true; touch = true
    check('URL ?dsh-mobile-fullscreen=off disables auto-fullscreen on touch', fsMgr.autoEnabled() === false)
    const before = fsCalls.length
    await clickPlain(ordinaryBtn)
    check('touch tap does not fullscreen when off override set', fsCalls.length === before)
  }

  if (scenario === 'footer-button-toggle-and-cleanup') {
    window.localStorage.setItem('dsh-mobile-flow:auto-fullscreen', 'off') // isolate manual button behavior
    await tapTarget(q('[data-dmf-fab]'))
    const sheet = q('[data-dmf-sheet]')
    check('sheet opened for footer button test', sheet !== null)
    check('footer height did not gain an extra row (buttons share .dmf-ss-foot)',
      q('.dmf-ss-foot .dmf-ss-footbtns') !== null && q('[data-dmf-action="hide-fab"]').parentElement === q('.dmf-ss-footbtns'))
    const fsBtn = q('[data-dmf-action="toggle-fullscreen"]')
    check('footer shows 「全屏」 when not fullscreen (plain text, no missing glyph boxes)', fsBtn !== null && fsBtn.textContent.trim() === '全屏' && fsBtn.getAttribute('data-fs-active') === '0')
    await clickPlain(fsBtn)
    await act(async () => { await sleep(20) })
    check('clicking 「全屏」 enters fullscreen and closes sheet',
      fsEl === document.documentElement && q('[data-dmf-sheet]') === null)

    await tapTarget(q('[data-dmf-fab]'))
    const fsBtn2 = q('[data-dmf-action="toggle-fullscreen"]')
    check('when fullscreen, footer button label flips to 「退出全屏」',
      fsBtn2 !== null && fsBtn2.textContent.includes('退出全屏') && fsBtn2.getAttribute('data-fs-active') === '1')
    await clickPlain(fsBtn2)
    await act(async () => { await sleep(20) })
    check('clicking 「退出全屏」 exits fullscreen, closes sheet and marks manualExitDone (no auto re-entry)',
      fsEl === null && q('[data-dmf-sheet]') === null && fsMgr.getDiag().manualExitDone === true)

    // Cleanup: dispose effects -> window gesture listeners removed
    await act(async () => { root.unmount() })
    for (const d of disposers.splice(0).reverse()) { try { d() } catch {} }
    window.localStorage.removeItem('dsh-mobile-flow:auto-fullscreen')
    const before = fsCalls.length
    await clickPlain(ordinaryBtn)
    check('after plugin dispose, global gesture listeners are removed (no fullscreen calls)', fsCalls.length === before)
  }
} catch (err) {
  check('scenario threw no unexpected exception', false, err?.stack || String(err))
}

process.exit(failures.length ? 1 : 0)
