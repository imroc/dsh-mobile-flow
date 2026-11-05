/**
 * Render test for dsh-mobile-flow's native input takeover.
 * Loads the real plugin bundle (lib/client.js) in a jsdom page shaped like the
 * DSH composer card, renders the slot component, and drives the input path.
 */
/**
 * dsh-mobile-flow — native input takeover render test.
 *
 * Runs the real `lib/client.js` bundle in a jsdom page shaped like the DSH
 * composer card, renders the slot entry through React, and drives the input
 * path (typing, IME composition, Enter, machine-side writes, phase flips).
 *
 *   npm install --no-save jsdom react@18 react-dom@18
 *   node test/takeover.test.mjs
 *
 * Last line is `==== ALL CHECKS PASSED ====` (exit 0) or the failure list.
 */
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

/* Install the jsdom globals BEFORE React loads: React DOM decides at import
   time whether it runs in a browser, and loading it against a Node global
   would take the server path and break its event system. */

const PLUGIN = new URL('../lib/client.js', import.meta.url).pathname

const dom = new JSDOM(`<!doctype html><html><head></head><body>
  <div data-composer-card>
    <div class="anchor"></div>
    <div data-input-scroll>
      <div class="grow">
        <div data-composer-input contenteditable="true" data-placeholder="给 DeepSeek 发送消息"></div>
        <div data-composer-placeholder>给 DeepSeek 发送消息</div>
      </div>
    </div>
    <div class="row">
      <div class="fx_tools"><button aria-label="添加附件">attach</button></div>
      <div class="fx_trailing"><button class="fx_primary" aria-label="发送消息" disabled>send</button></div>
    </div>
  </div>
</body></html>`, {
  /* Diagnostics on: this run also covers the debug panel and the bench, which
     are the only read-out on a phone (see the last section). */
  url: 'http://127.0.0.1:3080/?dsh-mobile-input=debug,bench',
  pretendToBeVisual: true,
})

const { window } = dom
const { document } = window

// --- platform stubs the DSH shell provides -----------------------------
/* The device facts the takeover's default gate reads. Mutable so the
   wide-viewport section at the end can simulate a tablet and a desktop. */
const device = { narrow: true, touch: false }
window.matchMedia = query => ({
  matches: /max-width:\s*720px/.test(query)
    ? device.narrow
    : (/any-pointer:\s*coarse/.test(query) ? device.touch : false),
  media: query,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
})
Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true })
window.ResizeObserver = class { observe() {} disconnect() {} }
window.requestAnimationFrame = fn => window.setTimeout(() => fn(Date.now()), 0)
window.cancelAnimationFrame = id => window.clearTimeout(id)

const scroll = document.querySelector('[data-input-scroll]')
const card = document.querySelector('[data-composer-card]')
for (const el of [card, scroll]) {
  el.getBoundingClientRect = () => (el === card
    ? { left: 20, top: 400, right: 370, bottom: 480, width: 350, height: 80, x: 20, y: 400 }
    : { left: 21, top: 411, right: 355, bottom: 479, width: 334, height: 68, x: 21, y: 411 })
  Object.defineProperty(el, 'clientLeft', { value: 0 })
  Object.defineProperty(el, 'clientTop', { value: 0 })
  Object.defineProperty(el, 'clientWidth', { value: 334 })
  Object.defineProperty(el, 'clientHeight', { value: 68 })
}

// --- globals the bundle expects ---------------------------------------
const modLoader = { load: registration => { window.__registration = registration } }
window.__ModuleLoader__ = modLoader
globalThis.window = window
globalThis.document = document
globalThis.HTMLElement = window.HTMLElement
globalThis.KeyboardEvent = window.KeyboardEvent
globalThis.ClipboardEvent = window.ClipboardEvent
globalThis.ResizeObserver = window.ResizeObserver
globalThis.MutationObserver = window.MutationObserver
globalThis.requestAnimationFrame = window.requestAnimationFrame
globalThis.cancelAnimationFrame = window.cancelAnimationFrame
Object.defineProperty(globalThis, "navigator", { value: window.navigator, configurable: true })

const React = (await import('react')).default
const { createRoot } = await import('react-dom/client')
const { act } = await import('react-dom/test-utils')

const failures = []
const check = (name, ok, detail) => {
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(name)
}

// --- load the real bundle ---------------------------------------------
window.eval(readFileSync(PLUGIN, 'utf8'))
const registration = window.__registration
const plugin = registration.factory(name => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
})

// --- fake session input face -------------------------------------------
const calls = { setDraft: [], submit: 0 }
let snapshot = { draft: '', draftRev: 0, phase: 'plain', attachmentIds: [] }
const subscribers = []
const face = {
  setDraft(value) {
    calls.setDraft.push(value)
    if (typeof globalThis.__afterSetDraft === 'function') globalThis.__afterSetDraft(value)
    snapshot = { ...snapshot, draft: value, draftRev: snapshot.draftRev + 1 }
    for (const fn of subscribers) fn()
  },
  submit() { calls.submit += 1 },
  state: { getSnapshot: () => snapshot, subscribe: fn => { subscribers.push(fn); return () => {} } },
}
const components = new Map()
const slots = {
  inject: (key, cb) => { cb(); return () => {} },
  register: (spec, Comp) => { components.set(spec.name, Comp); return { spec } },
}
const scopedCtx = { get: name => name === 'conversation' ? { input: { for: () => face } } : undefined }
const sessionsService = { scope: () => scopedCtx }
/* Cordis contexts throw when an undeclared service is read as a property
   (`ctx.sessions` without inject); the proxy reproduces that so this test
   catches the class of bug instead of shipping it. */
const ctx = new Proxy({
  get: name => name === 'slots' ? slots : (name === 'sessions' ? sessionsService : undefined),
  effect: fn => fn(),
}, {
  get(target, prop) {
    if (prop in target) return target[prop]
    throw new Error(`cannot get property "${String(prop)}" without inject`)
  },
})
plugin.apply(ctx)

const component = components.get('conversation.input.overlay')
const toggleComponent = components.get('conversation.input.left')
check('plugin registered the overlay entry', component !== undefined)
check('plugin registered the tool-row escape hatch', toggleComponent !== undefined)

// --- render -------------------------------------------------------------
const host = document.createElement('div')
document.querySelector('.anchor').append(host)
const props = {
  sessionId: 'session-test',
  useInput: sel => sel(snapshot),
  inputActions: { setDraft: face.setDraft, submit: face.submit },
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const root = createRoot(host)
/* A harness wrapper that subscribes to the fake store like the real slot
   binding does, so machine publishes re-render the entry. */
function Harness() {
  const [, bump] = React.useState(0)
  React.useEffect(() => {
    const off = face.state.subscribe(() => bump(n => n + 1))
    return () => { off() }
  }, [])
  return React.createElement(component, props)
}
await act(async () => { root.render(React.createElement(Harness)) })

const wrap = host.querySelector('[data-mobile-input-wrap]')
const area = host.querySelector('[data-mobile-input]')
check('wrapper + textarea rendered', wrap !== null && area !== null)
check('card marked as taken over', card.hasAttribute('data-mobile-input-active'))
check('textarea picks up the stock placeholder', area.placeholder === '给 DeepSeek 发送消息', area.placeholder)
check('geometry copied from the stock scrollport',
  wrap.style.left === '1px' && wrap.style.top === '11px' && wrap.style.width === '334px' && wrap.style.height === '68px',
  `left=${wrap.style.left} top=${wrap.style.top} w=${wrap.style.width} h=${wrap.style.height}`)
check('editability mirrored from the stock editor', area.readOnly === false, `readOnly=${area.readOnly}`)

// typing through the native input
await act(async () => {
  area.value = '移动端输入法测试'
  area.dispatchEvent(new window.Event('input', { bubbles: true }))
})
check('typing is deferred (no DOM churn per keystroke)', calls.setDraft.length === 0, JSON.stringify(calls.setDraft))
await act(async () => { area.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })) })
check('blur commits the field into the input machine', calls.setDraft.at(-1) === '移动端输入法测试', JSON.stringify(calls.setDraft))
// a trigger character must reach the machine at once (the `/` menu needs it)
await act(async () => {
  area.value = '/goal'
  area.dispatchEvent(new window.Event('input', { bubbles: true }))
})
check('trigger character commits immediately', calls.setDraft.at(-1) === '/goal', JSON.stringify(calls.setDraft.at(-1)))
/* v0.6.0: characters typed AFTER the trigger must NOT be mirrored per keystroke
   (that per-keystroke mirror is what closed the ArkWeb keyboard). */
const draftsBefore = calls.setDraft.length
await act(async () => {
  area.value = '/goal now'
  area.dispatchEvent(new window.Event('input', { bubbles: true }))
})
check('typing after a trigger does not mirror per keystroke (no slash loop)',
  calls.setDraft.length === draftsBefore, JSON.stringify(calls.setDraft.slice(-3)))
await act(async () => {
  area.value = '/goal now/'
  area.dispatchEvent(new window.Event('input', { bubbles: true }))
})
check('a NEW trigger character mirrors again', calls.setDraft.at(-1) === '/goal now/',
  JSON.stringify(calls.setDraft.at(-1)))

// an external machine write lands in the textarea (send committed / restore)
await act(async () => { face.setDraft('') })
check('external draft change clears the textarea', area.value === '', JSON.stringify(area.value))

// composition round trip
await act(async () => {
  area.dispatchEvent(new window.CompositionEvent('compositionstart', { bubbles: true }))
  area.value = '语音输入'
  area.dispatchEvent(new window.Event('input', { bubbles: true }))
  area.dispatchEvent(new window.CompositionEvent('compositionend', { bubbles: true, data: '语音输入' }))
})
check('composition is deferred too', !calls.setDraft.includes('语音输入'), JSON.stringify(calls.setDraft))
await act(async () => { area.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })) })
check('composition text commits on blur', calls.setDraft.at(-1) === '语音输入', JSON.stringify(calls.setDraft.at(-1)))

// Enter replays the stock send gesture (no Lexical here -> the face fallback)
await act(async () => {
  area.value = '回车发送'
  const enter = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  area.dispatchEvent(enter)
})
check('enter sends through the session face', calls.submit === 1, `submit calls=${calls.submit}`)

// shift+enter is a newline, never a send
await act(async () => {
  const shiftEnter = new window.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true })
  area.dispatchEvent(shiftEnter)
})
check('shift+enter does not send', calls.submit === 1, `submit calls=${calls.submit}`)

// When the stock keymap consumes the replay (the real product path), our
// fallback must stay silent — no double submit.
let replay = null
const stockHandler = ev => { replay = ev, ev.preventDefault() }
const editorEl = card.querySelector('[data-composer-input]')
editorEl.addEventListener('keydown', stockHandler)
await act(async () => {
  area.value = '再次回车'
  area.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
})
check('enter is replayed onto the stock editor', replay !== null && replay.key === 'Enter' && replay.cancelable === true,
  replay === null ? 'no replay seen' : `key=${replay.key}`)
check('consumed replay does not fall back to a second submit', calls.submit === 1, `submit calls=${calls.submit}`)
editorEl.removeEventListener('keydown', stockHandler)

const seat = host.querySelector('[data-mobile-input-wrap]')
Object.defineProperty(seat, 'getBoundingClientRect', {
  value: () => ({ left: 0, top: 0, right: 334, bottom: 68, width: 334, height: 68, x: 0, y: 0 }),
})

// Send-button bridge (2026-09-21 phone report: "typed text, the send button is
// grey — looks like it cannot send"). The button's gate AND face read the
// machine draft, which stays stale while the user types, so the tap is carried
// by the capture pointerdown: commit, then run the product's own send gesture.
const sendButton = document.querySelector('[aria-label="发送消息"]')
sendButton.getBoundingClientRect = () => ({ left: 300, top: 500, right: 350, bottom: 530, width: 50, height: 30, x: 300, y: 500 })
const attachButton = document.querySelector('[aria-label="添加附件"]')
/* Outside the seat box, so the tap counts as a toolbar tap. */
attachButton.getBoundingClientRect = () => ({ left: 40, top: 500, right: 70, bottom: 530, width: 30, height: 30, x: 40, y: 500 })
let sendClicks = 0
sendButton.addEventListener('click', () => { sendClicks += 1 })
const tapAt = (target, x, y) => {
  const event = new window.PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x, clientY: y })
  target.dispatchEvent(event)
  return event
}
await act(async () => {
  area.value = '桥接发送'
  area.dispatchEvent(new window.Event('input', { bubbles: true }))
})
check('bridge: the typed text is still uncommitted before the tap', calls.setDraft.at(-1) !== '桥接发送', JSON.stringify(calls.setDraft.at(-1)))
const submitsBefore = calls.submit
const carried = await act(async () => tapAt(sendButton, 320, 515))
check('bridge: tapping the (disabled) send button commits the draft',
  calls.setDraft.at(-1) === '桥接发送', JSON.stringify(calls.setDraft.at(-1)))
check('bridge: the tap runs the product send gesture (Enter path)',
  calls.submit === submitsBefore + 1, `submits=${calls.submit - submitsBefore}`)
check('bridge: the gesture is carried inside the tap, not replayed later',
  sendClicks === 0 && carried.defaultPrevented === true,
  `clicks=${sendClicks} prevented=${carried.defaultPrevented}`)

// The engine's own trailing click (2026-10-12 tablet report: "sending a message
// kills the session"): canceling pointerdown does NOT cancel the tap's click,
// and by the time it lands the machine draft is empty and a turn is live — so
// the product reads its primary button as Stop and cancels the very turn the
// user just sent into. The bridge swallows that one click.
let documentClicks = 0
const countClick = () => { documentClicks += 1 }
document.addEventListener('click', countClick)
const trailing = new window.MouseEvent('click', { bubbles: true, cancelable: true, clientX: 320, clientY: 515 })
sendButton.dispatchEvent(trailing)
document.removeEventListener('click', countClick)
check('bridge: the tap’s own trailing click is swallowed (no Stop gesture on that button)',
  trailing.defaultPrevented === true && documentClicks === 0 && sendClicks === 0,
  `prevented=${trailing.defaultPrevented} reachedDocument=${documentClicks} clicks=${sendClicks}`)

// A click with no carried tap in front of it is the product's own gesture and
// must keep working — that is the only way the running turn's Stop is reached.
await act(async () => {
  area.value = ''
  area.dispatchEvent(new window.Event('input', { bubbles: true }))
})
await act(async () => tapAt(attachButton, 55, 515))
const passThrough = new window.MouseEvent('click', { bubbles: true, cancelable: true, clientX: 320, clientY: 515 })
sendButton.dispatchEvent(passThrough)
check('bridge: an untouched click keeps the product’s own gesture (Stop stays reachable)',
  passThrough.defaultPrevented === false && sendClicks === 1,
  `prevented=${passThrough.defaultPrevented} clicks=${sendClicks}`)

// A toolbar button that does NOT depend on the draft keeps its own gesture: the
// commit is bookkeeping, the tap runs untouched.
let attachClicks = 0
attachButton.addEventListener('click', () => { attachClicks += 1 })
await act(async () => {
  area.value = '工具行'
  area.dispatchEvent(new window.Event('input', { bubbles: true }))
})
const bypassed = await act(async () => tapAt(attachButton, 55, 515))
check('other toolbar taps commit the draft too', calls.setDraft.at(-1) === '工具行', JSON.stringify(calls.setDraft.at(-1)))
check('other toolbar taps are left to the engine', bypassed.defaultPrevented === false && calls.submit === submitsBefore + 1,
  `prevented=${bypassed.defaultPrevented} submits=${calls.submit - submitsBefore}`)
globalThis.__afterSetDraft = null

// The stock editor is taken out of the focus / IME tree while we own the field.
check('stock editor neutralised (inert + aria-hidden)',
  editorEl.hasAttribute('inert') && editorEl.getAttribute('aria-hidden') === 'true',
  `inert=${editorEl.hasAttribute('inert')} aria-hidden=${editorEl.getAttribute('aria-hidden')}`)

// While the field holds UNCOMMITTED text it owns it (an external write would
// reset an IME session mid-typing); once that text was flushed at a commit
// point, the app is the authority again — that is how a command picked from the
// slash menu lands in the field.
await act(async () => { area.focus() })
await act(async () => {
  area.value = '未提交的文字'
  area.dispatchEvent(new window.Event('input', { bubbles: true }))
})
await act(async () => { face.setDraft('外部写入不应覆盖') })
check('focused field keeps UNCOMMITTED text over external writes', area.value === '未提交的文字',
  `value="${area.value}"`)
await act(async () => { area.blur() })
await act(async () => { await new Promise(r => setTimeout(r, 5)) })
await act(async () => { area.focus() })
await act(async () => { face.setDraft('菜单插入的命令') })
check('a flushed field adopts app-side writes (menu pick lands)', area.value === '菜单插入的命令',
  `value="${area.value}"`)
// ...but a committed send still clears it.
await act(async () => { face.setDraft('') })
check('committed send still clears the focused field', area.value === '', `value="${area.value}"`)
await act(async () => { area.blur() })
await act(async () => { face.setDraft('失焦后应采纳') })
check('blurred field adopts external writes', area.value === '失焦后应采纳', `value="${area.value}"`)

// Tap forwarding: a tap anywhere in the input box focuses the field, whatever
// the engine did with the layers above it.
await act(async () => {
  face.setDraft('')
})
document.body.focus()
await act(async () => { area.blur() })
await act(async () => {
  seat.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))
})
check('tapping the seat focuses the field', document.activeElement === host.querySelector('[data-mobile-input]'),
  `active=${(document.activeElement || {}).tagName}`)

// The escape hatch flips the preference and hands the surface back.
window.localStorage.removeItem('dsh-mobile-flow:input')
const toggleHost = document.createElement('div')
document.body.append(toggleHost)
const toggleRoot = createRoot(toggleHost)
await act(async () => { toggleRoot.render(React.createElement(toggleComponent, {})) })
const button = toggleHost.querySelector('[data-mobile-input-toggle]')
check('escape hatch renders on narrow viewports', button !== null && button.getAttribute('data-state') === 'on',
  button === null ? 'missing' : `state=${button.getAttribute('data-state')}`)
await act(async () => { button.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('escape hatch persists the preference',
  window.localStorage.getItem('dsh-mobile-flow:input') === 'off',
  String(window.localStorage.getItem('dsh-mobile-flow:input')))
const copyChip = toggleHost.querySelector('[data-mobile-input-copy]')
check('tool row carries a copy-log chip while diagnostics are on', copyChip !== null)
const diagnosticsChip = toggleHost.querySelector('[data-mobile-input-diagnostics]')
check('tool row carries the diagnostics switch', diagnosticsChip !== null
  && diagnosticsChip.getAttribute('data-state') === 'on',
  diagnosticsChip === null ? 'missing' : `state=${diagnosticsChip.getAttribute('data-state')}`)
/* Long press on the escape hatch calls the diagnostics controls out (and the
   click that ends the press must not flip the input preference). */
window.localStorage.setItem('dsh-mobile-flow:reveal', '1')
window.dispatchEvent(new window.Event('dsh-mobile-flow:reveal-change'))
check('the diagnostics chip renders once revealed (or while diagnostics are on)',
  toggleHost.querySelector('[data-mobile-input-diagnostics]') !== null)
window.localStorage.removeItem('dsh-mobile-flow:reveal')
window.dispatchEvent(new window.Event('dsh-mobile-flow:reveal-change'))
await act(async () => { toggleHost.querySelector('[data-mobile-input-toggle]').dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true })) })
await act(async () => { await new Promise(r => setTimeout(r, 700)) })
await act(async () => { toggleHost.querySelector('[data-mobile-input-toggle]').dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true })) })
check('long-press reveals the diagnostics controls', window.localStorage.getItem('dsh-mobile-flow:reveal') === '1',
  String(window.localStorage.getItem('dsh-mobile-flow:reveal')))
await act(async () => { toggleHost.querySelector('[data-mobile-input-toggle]').dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('the click that ends a long press does not flip the input preference',
  window.localStorage.getItem('dsh-mobile-flow:input') === 'off',
  String(window.localStorage.getItem('dsh-mobile-flow:input')))

window.localStorage.setItem('dsh-mobile-flow:diagnostics', 'bench')
await act(async () => { diagnosticsChip.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('the diagnostics switch clears the persisted request',
  window.localStorage.getItem('dsh-mobile-flow:diagnostics') === null,
  String(window.localStorage.getItem('dsh-mobile-flow:diagnostics')))
check('escape hatch unmounts the native textarea',
  host.querySelector('[data-mobile-input]') === null && !card.hasAttribute('data-mobile-input-active'))
await act(async () => { toggleRoot.unmount() })
// back to the default preference for the remaining checks
await act(async () => {
  window.localStorage.removeItem('dsh-mobile-flow:input')
  window.dispatchEvent(new window.Event('dsh-mobile-flow:preference'))
})

// 0.2.2 hold phase: a sent draft waits in the takeover, read-only, until the
// Host accepts it. Releasing here would unmount the textarea mid-send and drop
// focus to <body>, costing a fresh tap per message (0.2.1 returns to `plain`
// immediately, so it never enters this state).
const rearmed = host.querySelector('[data-mobile-input]')
check('preference reset re-arms the takeover', rearmed !== null)
await act(async () => {
  snapshot = { ...snapshot, phase: 'sending' }
  for (const fn of subscribers) fn()
})
const held = host.querySelector('[data-mobile-input]')
check('sending keeps the takeover mounted (0.2.2 hold phase)', held !== null)
check('sending makes the field read-only', held !== null && held.readOnly === true,
  held === null ? 'missing' : `readOnly=${held.readOnly}`)
check('sending keeps the card marker', card.hasAttribute('data-mobile-input-active'))
// The Host accepts: editing resumes on the same field, no remount.
await act(async () => {
  snapshot = { ...snapshot, phase: 'plain', draft: '', draftRev: snapshot.draftRev + 1 }
  for (const fn of subscribers) fn()
})
const accepted = host.querySelector('[data-mobile-input]')
check('returning to plain after a send restores an editable field',
  accepted !== null && accepted.readOnly === false,
  accepted === null ? 'missing' : `readOnly=${accepted.readOnly}`)
check('the accepted send clears the field', accepted !== null && accepted.value === '',
  accepted === null ? 'missing' : `value="${accepted.value}"`)

// phase flip hands the surface back to the stock editor
await act(async () => {
  snapshot = { ...snapshot, phase: 'claimed' }
  for (const fn of subscribers) fn()
})
check('phase flip unmounts the native textarea', host.querySelector('[data-mobile-input]') === null)
check('phase flip clears the card marker (stock editor returns)',
  !card.hasAttribute('data-mobile-input-active'))
// ...and flipping back re-arms it from the machine's live draft
await act(async () => {
  snapshot = { ...snapshot, draft: '恢复的草稿', draftRev: snapshot.draftRev + 1, phase: 'plain' }
  for (const fn of subscribers) fn()
})
const restored = host.querySelector('[data-mobile-input]')
check('returning to plain re-mounts the textarea with the machine draft',
  restored !== null && restored.value === '恢复的草稿', restored === null ? 'missing' : `value="${restored.value}"`)
check('card marker restored', card.hasAttribute('data-mobile-input-active'))

/* ── trigger strategies (v0.7): resync mirrors without losing focus ─────── */
window.localStorage.setItem('dsh-mobile-flow:trigger', 'resync')
window.dispatchEvent(new window.Event('dsh-mobile-flow:trigger-change'))
{
  const area2 = host.querySelector('[data-mobile-input]')
  const seen = []
  area2.addEventListener('focus', () => seen.push('focus'))
  area2.addEventListener('blur', () => seen.push('blur'))
  const drafts = calls.setDraft.length
  await act(async () => {
    area2.focus()
    area2.value = '/goal'
    area2.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await act(async () => { await new Promise(r => setTimeout(r, 5)) })
  check('resync mirrors the trigger into the machine', calls.setDraft.at(-1) === '/goal',
    JSON.stringify(calls.setDraft.at(-1)))
  check('resync drops and retakes focus inside the same task', seen.join(',') === 'focus,blur,focus'
    || (seen.includes('blur') && seen.includes('focus')), JSON.stringify(seen))
  check('resync leaves the field focused with its text intact',
    document.activeElement === area2 && area2.value === '/goal', `${area2.value} active=${document.activeElement === area2}`)
  check('resync records no extra commit', calls.setDraft.length === drafts + 1, String(calls.setDraft.length - drafts))
  await act(async () => {
    area2.value = ''
    area2.dispatchEvent(new window.Event('input', { bubbles: true }))
    area2.blur()
  })
  await act(async () => { await new Promise(r => setTimeout(r, 5)) })
}
window.localStorage.removeItem('dsh-mobile-flow:trigger')
window.dispatchEvent(new window.Event('dsh-mobile-flow:trigger-change'))

/* ── v0.6: the typing path must not touch the DOM ───────────────────────── */

/** Collect synchronous DOM-mutation records for one observation window. */
const watcher = el => {
  const collected = []
  const observer = new window.MutationObserver(records => { collected.push(...records) })
  observer.observe(el, { attributes: true, childList: true, characterData: true, subtree: true })
  return {
    take: () => collected.concat(observer.takeRecords()),
    stop: () => observer.disconnect(),
  }
}

const panelBody = document.querySelector('[data-mobile-input-debug-body]')
const benchLog = document.querySelector('[data-mobile-input-log]')
const benchFields = [...document.querySelectorAll('[data-mobile-input-bench-field]')]
check('bench suppresses the debug panel (one log surface at a time)', panelBody === null)
check('bench log lives inside the top panel (never covers the composer)', benchLog !== null
  && benchLog.closest('[data-mobile-input-bench]') !== null)
check('bench ships the five variants (four fields + the iframe)', benchFields.length === 4 && document.querySelector('[data-mobile-input-bench-frame]') !== null,
  String(benchFields.length))
check('bench ships the isolated-document variant', document.querySelector('[data-mobile-input-bench-frame]') !== null)
check('bench exposes the growth switches', document.querySelector('[data-mobile-input-growth="live"]') !== null)
const variantsBox = document.querySelector('[data-mobile-input-bench-variants]')
check('the variant fields start collapsed (the real composer is the first test)', variantsBox.hidden === true)
await act(async () => {
  document.querySelector('[data-mobile-input-bench-variants-toggle]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
})
check('the variant toggle reveals the fields', variantsBox.hidden === false)

const field = host.querySelector('[data-mobile-input]')
const growRow = card.querySelector('[data-input-scroll]').firstElementChild
window.localStorage.removeItem('dsh-mobile-flow:growth')
window.dispatchEvent(new window.Event('dsh-mobile-flow:growth-change'))

await act(async () => { field.focus() })
/* A grown content height that must NOT be applied while the field has focus. */
Object.defineProperty(field, 'scrollHeight', { value: 120, configurable: true })
const pageWatch = watcher(document.documentElement)
const logBefore = benchLog.textContent
for (const text of ['一', '一二', '一二三', '一二三四']) {
  await act(async () => {
    field.value = text
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}
const typed = pageWatch.take()
check('typing writes NOTHING to the page DOM (the 0.6 invariant)', typed.length === 0,
  typed.map(r => `${r.type}:${r.attributeName ?? r.target.tagName}`).join(',') || 'clean')
check('typing never resizes the field (no height:0 probe, no autosize)', field.style.height !== '0px' && field.style.height !== '120px',
  `h=${field.style.height}`)
check('typing does not repaint the bench log', benchLog.textContent === logBefore)
check('field keeps every typed character', field.value === '一二三四', field.value)
check('nothing stole focus while typing', document.activeElement === field,
  `active=${(document.activeElement || {}).tagName}`)
pageWatch.stop()

await act(async () => { field.blur() })
await act(async () => { await new Promise(r => setTimeout(r, 5)) })
check('blur commits the typing into the machine', calls.setDraft.at(-1) === '一二三四', JSON.stringify(calls.setDraft.at(-1)))
check('the commit point applies the content height', field.style.height === '120px', `h=${field.style.height}`)
check('the commit point grows the stock row too', growRow.style.minHeight === '120px', `min=${growRow.style.minHeight}`)
check('the log panel repaints once typing stops', benchLog.textContent !== logBefore)

/* Typing again with yet another content height: still nothing may move. */
await act(async () => { field.focus() })
Object.defineProperty(field, 'scrollHeight', { value: 200, configurable: true })
await act(async () => {
  field.value = '一二三四五'
  field.dispatchEvent(new window.Event('input', { bubbles: true }))
})
check('a second typing round keeps the settled height', field.style.height === '120px', `h=${field.style.height}`)
await act(async () => { field.blur() })
await act(async () => { await new Promise(r => setTimeout(r, 5)) })
check('the next commit point picks the new height up', field.style.height === '200px', `h=${field.style.height}`)

/* The machine draft is stale while typing: an EMPTY publish is not a user
   clear and must not wipe the field. */
await act(async () => { field.focus() })
await act(async () => {
  field.value = '未提交的文字'
  field.dispatchEvent(new window.Event('input', { bubbles: true }))
})
await act(async () => { face.setDraft('') })
check('an empty machine publish cannot wipe uncommitted typing', field.value === '未提交的文字', field.value)
await act(async () => { field.blur() })
await act(async () => { await new Promise(r => setTimeout(r, 5)) })
check('blur then publishes the preserved text', calls.setDraft.at(-1) === '未提交的文字', JSON.stringify(calls.setDraft.at(-1)))

/* Bench control experiment: only variant C may write to the DOM while typing. */
const benchWatchers = benchFields.map(watcher)
await act(async () => {
  for (const el of benchFields) {
    el.focus()
    el.value = '测'
    el.dispatchEvent(new window.Event('input', { bubbles: true }))
  }
})
const benchWrites = benchWatchers.map(w => w.take().length)
check('bench C reproduces the per-keystroke style write', benchWrites[2] > 0, JSON.stringify(benchWrites))
check('bench A/B/D write nothing on input', benchWrites[0] === 0 && benchWrites[1] === 0 && benchWrites[3] === 0,
  JSON.stringify(benchWrites))
await act(async () => { for (const el of benchFields) el.blur() })
benchWatchers.forEach(w => w.stop())
check('the bench log repaints once typing stops', benchLog.textContent.includes('A input 1 chars'),
  JSON.stringify(benchLog.textContent.split('\n').slice(-3)))

/* Keyboard transitions are the evidence a phone report is made of. */
Object.defineProperty(window, 'innerHeight', { value: 400, configurable: true })
await act(async () => { window.dispatchEvent(new window.Event('resize')) })
check('keyboard transitions land in the diary', benchLog.textContent.includes('KEYBOARD 768->400px'),
  JSON.stringify(benchLog.textContent.split('\n').slice(-2)))

/* The bench growth switch drives the production field's policy. */
const liveButton = document.querySelector('[data-mobile-input-growth="live"]')
await act(async () => { liveButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
check('bench growth switch persists the mode',
  window.localStorage.getItem('dsh-mobile-flow:growth') === 'live',
  String(window.localStorage.getItem('dsh-mobile-flow:growth')))
await act(async () => {
  window.localStorage.removeItem('dsh-mobile-flow:growth')
  window.dispatchEvent(new window.Event('dsh-mobile-flow:growth-change'))
})

/* ── any viewport, any touch device: the switch is not a phone control ────
   A HarmonyOS/Android tablet loses typed text to its IME exactly like a phone
   does, at 1280px (user report 2026-10-05: MatePad + Doubao voice input). So:
   the escape hatch renders on EVERY viewport, the default gate is "narrow OR
   touch", and a wide mouse-only desktop stays untouched. */
{
  const mountPair = async () => {
    const overlayHost = document.createElement('div')
    overlayHost.className = 'anchor2'
    document.querySelector('.anchor').append(overlayHost)
    const overlayRoot = createRoot(overlayHost)
    await act(async () => { overlayRoot.render(React.createElement(Harness)) })
    const chipHost = document.createElement('div')
    document.body.append(chipHost)
    const chipRoot = createRoot(chipHost)
    await act(async () => { chipRoot.render(React.createElement(toggleComponent, {})) })
    return { overlayHost, overlayRoot, chipHost, chipRoot }
  }
  const unmountPair = async (pair) => {
    await act(async () => { pair.chipRoot.unmount() })
    await act(async () => { pair.overlayRoot.unmount() })
  }
  const chipState = (pair) => {
    const chip = pair.chipHost.querySelector('[data-mobile-input-toggle]')
    return chip === null ? null : chip.getAttribute('data-state')
  }
  const takeoverOn = (pair) => pair.overlayHost.querySelector('[data-mobile-input]') !== null
    && card.hasAttribute('data-mobile-input-active')

  /* Detach the narrow-viewport pair from the body checks above. */
  await act(async () => { toggleRoot.unmount() })
  await act(async () => { root.unmount() })
  await act(async () => {
    window.localStorage.removeItem('dsh-mobile-flow:input')
    window.dispatchEvent(new window.Event('dsh-mobile-flow:preference'))
  })
  check('unmounting the narrow pair leaves the card unmarked', !card.hasAttribute('data-mobile-input-active'))

  /* 1) wide + mouse only: no takeover (the desktop promise), chip still there */
  device.narrow = false
  device.touch = false
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true })
  let pair = await mountPair()
  check('wide mouse-only viewport: no takeover by default', takeoverOn(pair) === false)
  check('wide mouse-only viewport: the escape hatch still renders', chipState(pair) === 'off', String(chipState(pair)))

  /* 2) the chip asks for it explicitly: the takeover works on a wide viewport */
  await act(async () => {
    pair.chipHost.querySelector('[data-mobile-input-toggle]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
  check('the chip turns the takeover on at any width', takeoverOn(pair) === true && chipState(pair) === 'on',
    `chip=${chipState(pair)}`)
  check('the explicit switch is persisted', window.localStorage.getItem('dsh-mobile-flow:input') === 'on',
    String(window.localStorage.getItem('dsh-mobile-flow:input')))
  await act(async () => {
    pair.chipHost.querySelector('[data-mobile-input-toggle]').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  })
  check('a second tap hands the surface back', takeoverOn(pair) === false && chipState(pair) === 'off')
  await unmountPair(pair)

  /* 3) wide + touch (a tablet): the takeover is on by default, no preference */
  await act(async () => {
    window.localStorage.removeItem('dsh-mobile-flow:input')
    window.dispatchEvent(new window.Event('dsh-mobile-flow:preference'))
  })
  device.touch = true
  pair = await mountPair()
  check('wide touch device (tablet): the takeover is on by default', takeoverOn(pair) === true, `chip=${chipState(pair)}`)
  check('wide touch device: the chip reads as enabled', chipState(pair) === 'on', String(chipState(pair)))
  await unmountPair(pair)

  /* 4) coarse-pointer unsupported, but the device still reports touch points */
  device.touch = false
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 5, configurable: true })
  pair = await mountPair()
  check('touch detected through navigator.maxTouchPoints alone', takeoverOn(pair) === true)
  await unmountPair(pair)

  /* Leave the environment (and the viewport) as the earlier sections found it. */
  device.narrow = true
  device.touch = false
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 0, configurable: true })
  await act(async () => {
    window.localStorage.removeItem('dsh-mobile-flow:input')
    window.dispatchEvent(new window.Event('dsh-mobile-flow:preference'))
  })
}

console.log(`\n==== ${failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} FAILED`} ====`)
for (const f of failures) console.log(`  FAIL: ${f}`)
process.exit(failures.length === 0 ? 0 : 1)
