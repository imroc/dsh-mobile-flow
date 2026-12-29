/**
 * dsh-mobile-flow — session switcher (FAB + bottom sheet) render test.
 *
 * Runs the real shipped `lib/client.js` in jsdom, mounts the `shell.overlay`
 * slot entry through real React (`react-dom/client`), and drives tap/drag,
 * MRU + "switch back to previous", visibility filtering, status badges,
 * search / IME focus rules, Escape capture, and escape hatches.
 *
 *   node test/session-switcher.test.mjs
 */
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

const PLUGIN = new URL('../lib/client.js', import.meta.url).pathname

const dom = new JSDOM(`<!doctype html><html><head></head><body>
  <div id="overlay-root"></div>
</body></html>`, { url: 'http://127.0.0.1:3080/', pretendToBeVisual: true })

const { window } = dom
const { document } = window

const device = { narrow: true, touch: true }
window.matchMedia = query => ({
  matches: /max-width:\s*720px/.test(query) ? device.narrow : (/any-pointer:\s*coarse/.test(query) ? device.touch : false),
  media: query,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
})
Object.defineProperty(window.navigator, 'maxTouchPoints', { get: () => (device.touch ? 5 : 0), configurable: true })
window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
window.requestAnimationFrame = fn => window.setTimeout(() => fn(Date.now()), 0)
window.cancelAnimationFrame = id => window.clearTimeout(id)

window.__ModuleLoader__ = { load: registration => { window.__registration = registration } }
globalThis.window = window
globalThis.document = document
globalThis.HTMLElement = window.HTMLElement
globalThis.MutationObserver = window.MutationObserver
globalThis.ResizeObserver = window.ResizeObserver
globalThis.requestAnimationFrame = window.requestAnimationFrame
globalThis.cancelAnimationFrame = window.cancelAnimationFrame
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { createRoot } = await import('react-dom/client')
const act = React.act || (await import('react-dom/test-utils')).act

const failures = []
const check = (name, ok, detail) => {
  console.log(`${ok ? '  ✅' : '  ❌'} ${name}${detail === undefined ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(name)
}

window.eval(readFileSync(PLUGIN, 'utf8'))
const plugin = window.__registration.factory(name => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
})

/* --- Fake ObservableSnapshot stores (cached snapshot object identity) --- */
function makeStore(initial) {
  const listeners = new Set()
  let snap = initial
  return {
    getSnapshot: () => snap,
    subscribe: cb => { listeners.add(cb); return () => listeners.delete(cb) },
    set(next) { snap = next; for (const cb of [...listeners]) cb() },
  }
}

const now = Date.now()
function makeFixture() {
  const byId = {
    sA: { id: 'sA', title: '技能文档优化', displayTitle: '技能文档优化', cwd: '/work/dsh-agent', updatedAt: now - 60_000, running: false, blank: false, retainedBy: { mainView: 1 } },
    sB: { id: 'sB', title: 'Pod ENI 排障', displayTitle: 'Pod ENI 排障', cwd: '/work/tke', updatedAt: now - 120_000, running: true, blank: false, retainedBy: { mainView: 0 } },
    sC: { id: 'sC', title: '网关联调', displayTitle: '网关联调', cwd: '/work/maas', updatedAt: now - 300_000, running: false, blank: false, retainedBy: { mainView: 0 } },
    sOld: { id: 'sOld', title: '早期架构讨论', displayTitle: '早期架构讨论', cwd: '/work/dsh-agent', updatedAt: now - 86_400_000, running: false, blank: false, retainedBy: { mainView: 0 } },
    sSub: { id: 'sSub', origin: 'subagent', parentId: 'sA', title: '子会话甲', displayTitle: '子会话甲', updatedAt: now - 10_000, running: true, blank: false, retainedBy: { mainView: 0 } },
    sSub2: { id: 'sSub2', origin: 'subagent', parentId: 'sB', title: '子会话乙', displayTitle: '子会话乙', updatedAt: now - 20_000, running: true, blank: false, retainedBy: { mainView: 0 } },
    sSide: { id: 'sSide', origin: 'side', title: '侧会话', displayTitle: '侧会话', updatedAt: now - 30_000, running: false, blank: false, retainedBy: { mainView: 0 } },
    sBlank: { id: 'sBlank', title: '', displayTitle: '新会话', updatedAt: now - 5_000, running: false, blank: true, retainedBy: { mainView: 0 } },
    sArch: { id: 'sArch', title: '已归档会话', displayTitle: '已归档会话', updatedAt: now - 50_000, running: false, blank: false, retainedBy: { mainView: 0 } },
  }
  const ids = ['sSub', 'sBlank', 'sB', 'sSide', 'sC', 'sOld', 'sA', 'sArch', 'sSub2']
  return {
    ids,
    byId,
    phase: 'ready',
    projectionsBySession: {
      sB: { values: { subagentCatalog: [{ id: 'sSub' }, { id: 'sSub2' }] } },
    },
  }
}

let listState = makeFixture()
const listStore = makeStore(listState)
const wsStore = makeStore({
  items: [
    { workspaceId: 'w1', title: 'dsh-agent', path: '/work/dsh-agent', sessionIds: ['sA', 'sOld', 'sBlank'] },
    { workspaceId: 'w2', title: 'tke-agent', path: '/work/tke', sessionIds: ['sB'] },
  ],
  pinnedSessionIds: [],
  archivedSessionIds: ['sArch'],
  phase: 'ready',
})
const statusMap = new Map([
  ['sB', { running: true, pendingInteraction: undefined, completionUnread: false, completionFailed: false }],
  ['sC', { running: false, pendingInteraction: undefined, completionUnread: true, completionFailed: false }],
])
const statusStore = makeStore(statusMap)

const opened = []
let started = 0

const components = new Map()
const slots = {
  inject: (key, cb) => { cb(); return () => {} },
  register: (spec, Comp) => {
    const key = spec.id || spec.name
    components.set(key, Comp)
    return () => { components.delete(key) }
  },
}
const disposers = []
const ctxServices = {
  slots,
  sessions: { list: listStore, refresh: () => Promise.resolve() },
  workspaces: { list: wsStore },
  'uiSession:sessionStatus': statusStore,
  uiSession: { sessionStatus: statusStore },
  uiWorkspace: (() => ({
    openSession(id) {
      opened.push(id)
      // Mirror stock replaceMain: mainView retention moves to the opened row.
      const nextById = {}
      for (const k of Object.keys(listState.byId)) {
        nextById[k] = { ...listState.byId[k], retainedBy: { mainView: k === id ? 1 : 0 } }
      }
      listState = { ...listState, byId: nextById }
      listStore.set(listState)
    },
    startSession() { started += 1 },
  }))(),
}

/* Model Cordis's Context Proxy strictly: ctx.get(name) resolves from the store
   without inject, while ctx.<undeclared> throws `without inject` — exactly like
   Cordis's ReflectService.handler.get and NamespaceHandler. */
const ctx = new Proxy({
  effect: fn => { const d = fn(); if (typeof d === 'function') disposers.push(d); return d },
}, {
  get(target, prop, receiver) {
    if (prop === 'get') {
      return name => (Object.prototype.hasOwnProperty.call(ctxServices, name) ? ctxServices[name] : undefined)
    }
    if (Object.prototype.hasOwnProperty.call(target, prop)) return Reflect.get(target, prop, receiver)
    throw new Error(`cannot get property "${String(prop)}" without inject`)
  },
})

plugin.apply(ctx)
const Switcher = components.get('session-switcher')
check('session-switcher registered in shell.overlay', typeof Switcher === 'function')
check('plugin disposes switcher slot registration via ctx.effect', disposers.length >= 1)

const mountEl = document.getElementById('overlay-root')
const root = createRoot(mountEl)
await act(async () => { root.render(React.createElement(Switcher, {})) })

const q = sel => document.querySelector(sel)
const qa = sel => [...document.querySelectorAll(sel)]
const sessionIdsRendered = () => qa('[data-dmf-session]').map(el => el.getAttribute('data-dmf-session'))

function ptr(type, clientY, pointerId = 1) {
  const ev = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientY, button: 0 })
  ev.pointerId = pointerId
  ev.pointerType = 'touch'
  return ev
}

async function tapFab() {
  const fab = q('[data-dmf-fab]')
  await act(async () => {
    fab.dispatchEvent(ptr('pointerdown', 300))
    fab.dispatchEvent(ptr('pointerup', 300))
  })
  // Real browsers dispatch the touch-synthesized click in a LATER task, after
  // all setTimeout(0) callbacks from the touch dispatch have already run.
  await new Promise(r => setTimeout(r, 10))
  await act(async () => {
    fab.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

async function clickBtn(el) {
  await act(async () => { el.click() })
}

/* 1. Initial mount: FAB visible on touch device, sheet closed, no keyboard focus */
check('FAB rendered on touch/narrow device', q('[data-dmf-fab]') !== null)
check('sheet initially closed', q('[data-dmf-sheet]') === null)
check('switcher stylesheet injected once', qa('style[data-plugin="dsh-mobile-flow-switcher"]').length === 1)
check('switcher stylesheet keeps footer hide-button rule and list rule (CSS integrity)',
  qa('style[data-plugin="dsh-mobile-flow-switcher"]')[0].textContent.includes('.dmf-ss-hidebtn {')
    && qa('style[data-plugin="dsh-mobile-flow-switcher"]')[0].textContent.includes('.dmf-ss-list {')
    && !qa('style[data-plugin="dsh-mobile-flow-switcher"]')[0].textContent.includes('.dmf-ss-toprow'))
check('top header hidden by default on narrow/touch (<html> marker set)', document.documentElement.getAttribute('data-mobile-top-hidden') === '1')
check('FAB shows attention badge for unread completion in another session', q('[data-dmf-badge]')?.textContent === '1')

/* 2. Open via tap: does not autofocus search / pop keyboard */
await tapFab()
check('tap FAB opens bottom sheet once (trailing click swallowed)', q('[data-dmf-sheet]') !== null)
check('opening sheet does NOT focus any input (no IME popup)', !(document.activeElement instanceof window.HTMLInputElement),
  `activeElement=${document.activeElement?.tagName}`)

const idsOnOpen = sessionIdsRendered()
check('current session listed first', idsOnOpen[0] === 'sA', JSON.stringify(idsOnOpen))
check('status-priority order on open: current → running → unread done → plain (sA,sB,sC,sOld)',
  idsOnOpen.join(',') === 'sA,sB,sC,sOld', idsOnOpen.join(','))
check('subagent/side/non-current blank/archived sessions hidden',
  !idsOnOpen.includes('sSub') && !idsOnOpen.includes('sSub2') && !idsOnOpen.includes('sSide') && !idsOnOpen.includes('sBlank') && !idsOnOpen.includes('sArch'))
check('current row marked data-current=1', q('[data-dmf-session="sA"]')?.getAttribute('data-current') === '1')
check('running session shows subagent count and running label', q('[data-dmf-session="sB"]')?.textContent.includes('运行中 · 2 个子 Agent'),
  q('[data-dmf-session="sB"]')?.textContent)
check('unread completion session marked done', q('[data-dmf-session="sC"]')?.getAttribute('data-tone') === 'done')
check('running session dot marked running', q('[data-dmf-session="sB"]')?.getAttribute('data-tone') === 'running')
check('workspace label shown on row', q('[data-dmf-session="sB"]')?.textContent.includes('tke-agent'))

/* 3. Search: opens & focuses on explicit tap, filters live, Enter opens first hit */
await clickBtn(q('[data-dmf-action="search"]'))
const searchInput = q('[data-dmf-search]')
check('tapping 搜索 focuses the search input', document.activeElement === searchInput)
await act(async () => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(searchInput, '网关')
  searchInput.dispatchEvent(new window.Event('input', { bubbles: true }))
})
check('search filters rows to matching title', sessionIdsRendered().join(',') === 'sC', sessionIdsRendered().join(','))
await act(async () => {
  searchInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
})
check('Enter in search opens first match via uiWorkspace.openSession', opened.at(-1) === 'sC')
check('selecting a session closes the sheet', q('[data-dmf-sheet]') === null)
check('switching clears focus so IME does not stay up', !(document.activeElement instanceof window.HTMLInputElement))

/* 4. Reopen after switch: MRU promoted sC, prev target should be sA */
await tapFab()
check('current sC stays pinned first, running sB ranks above idle sA (status beats MRU)',
  sessionIdsRendered().join(',') === 'sC,sB,sA,sOld', sessionIdsRendered().join(','))
const prevBtn = q('[data-dmf-action="prev"]')
check('prev button shows target session title', prevBtn.textContent.includes('⇄') && prevBtn.textContent.includes('技能文档优化'), prevBtn.textContent)

/* 5. Switch back via 「⇄ 上一个」, then ping-pong back again (plan C) */
await clickBtn(prevBtn)
check('「⇄ 上一个」switches back to sA', opened.at(-1) === 'sA' && q('[data-dmf-sheet]') === null)
await tapFab()
await clickBtn(q('[data-dmf-action="prev"]'))
check('pressing 「⇄ 上一个」again pings back to sC', opened.at(-1) === 'sC', `last opened=${opened.at(-1)}`)

/* 6. New session button */
await tapFab()
await clickBtn(q('[data-dmf-action="new"]'))
check('「＋ 新会话」calls uiWorkspace.startSession() and closes sheet', started === 1 && q('[data-dmf-sheet]') === null)

/* 7. Drag FAB vertically: moves position, persists, does NOT open sheet */
const fab = q('[data-dmf-fab]')
const track = q('[data-dmf-track]')
track.getBoundingClientRect = () => ({ top: 56, bottom: 650, height: 594, width: 40, left: 340, right: 380 })
const beforePos = Number(track.style.getPropertyValue('--dmf-ss-pos'))
await act(async () => {
  fab.dispatchEvent(ptr('pointerdown', 300, 7))
  fab.dispatchEvent(ptr('pointermove', 380, 7))
  fab.dispatchEvent(ptr('pointerup', 380, 7))
})
// Even a delayed post-drag click (or cancelled-gesture click) is swallowed once.
await new Promise(r => setTimeout(r, 10))
await act(async () => {
  fab.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }))
})
const afterPos = Number(track.style.getPropertyValue('--dmf-ss-pos'))
check('dragging FAB moves position without opening sheet (delayed trailing click swallowed)', q('[data-dmf-sheet]') === null && afterPos > beforePos,
  `${beforePos} -> ${afterPos}`)
check('dragged position persisted in localStorage',
  Math.abs(Number(window.localStorage.getItem('dsh-mobile-flow:session-fab-pos')) - afterPos) < 1e-9)

/* 8. After the drag's click is consumed, a plain tap still opens */
await tapFab()
check('tap after drag opens sheet again', q('[data-dmf-sheet]') !== null)

/* 8b. Status tiers beat MRU; current pinned even with status; 「⇄ 上一个」 stays on MRU partner */
{
  // Right now current session is sC (tone=done) and MRU head pair is ['sC', 'sA'].
  const nextById = { ...listState.byId }
  nextById.sP = { id: 'sP', title: '权限确认会话', displayTitle: '权限确认会话', cwd: '/work/tke', updatedAt: now - 7_200_000, running: false, blank: false, retainedBy: { mainView: 0 } }
  nextById.sD = { id: 'sD', title: '报错未读会话', displayTitle: '报错未读会话', cwd: '/work/dsh-agent', updatedAt: now - 3_600_000, running: false, blank: false, retainedBy: { mainView: 0 } }
  nextById.sPlainNew = { id: 'sPlainNew', title: '刚更新但没状态', displayTitle: '刚更新但没状态', cwd: '/work/dsh-agent', updatedAt: now - 1_000, running: false, blank: false, retainedBy: { mainView: 0 } }
  await act(async () => {
    listState = { ...listState, ids: [...listState.ids, 'sP', 'sD', 'sPlainNew'], byId: nextById }
    listStore.set(listState)
    const nextStatus = new Map(statusStore.getSnapshot())
    nextStatus.set('sP', { running: false, pendingInteraction: { kind: 'approval' }, completionUnread: false, completionFailed: false })
    nextStatus.set('sD', { running: false, pendingInteraction: undefined, completionUnread: false, completionFailed: true })
    statusStore.set(nextStatus)
  })
  const sortedIds = sessionIdsRendered()
  check('pending sP outranks running sB, and all statused rows outrank plain idle rows regardless of recency',
    sortedIds.join(',') === 'sC,sP,sB,sD,sA,sPlainNew,sOld', sortedIds.join(','))
  check('current session sC (itself done-unread) stays pinned at index 0 ahead of pending sP', sortedIds[0] === 'sC')
  check('row data-status-rank tiers: pending=0, running=1, failed=2, plain=3',
    q('[data-dmf-session="sP"]')?.getAttribute('data-status-rank') === '0'
      && q('[data-dmf-session="sB"]')?.getAttribute('data-status-rank') === '1'
      && q('[data-dmf-session="sD"]')?.getAttribute('data-status-rank') === '2'
      && q('[data-dmf-session="sA"]')?.getAttribute('data-status-rank') === '3')
  check('sort-order hint line is NOT rendered (space saved for session rows)', q('[data-dmf-sortnote]') === null && !q('[data-dmf-sheet]').textContent.includes('同档按最近打开'))

  // sP (pending) sits at row #2, but 「⇄ 上一个」 must still target MRU partner sA, never sP.
  const prevBtn8b = q('[data-dmf-action="prev"]')
  check('「⇄ 上一个」 ignores row-2 pending session and keeps MRU partner (sA)',
    prevBtn8b.textContent.includes('技能文档优化') && !prevBtn8b.textContent.includes('权限确认会话'), prevBtn8b.textContent)
  await clickBtn(prevBtn8b)
  check('tapping 「⇄ 上一个」 switches to MRU partner sA even when sP is higher in status',
    opened.at(-1) === 'sA' && q('[data-dmf-sheet]') === null)
  await tapFab()
  // Now current is sA; pending sP stays at row #2 while MRU partner is sC -> prev must be sC.
  const prevBtn8c = q('[data-dmf-action="prev"]')
  check('after switching to sA, 「⇄ 上一个」 still points to MRU partner sC (ping-pong intact)',
    prevBtn8c.textContent.includes('网关联调') && q('[data-dmf-session="sP"]') !== null, prevBtn8c.textContent)
  await clickBtn(prevBtn8c)
  check('ping-pong back to sC works with pending session in list', opened.at(-1) === 'sC')

  // Clean up injected sessions so later tests run on the base fixture.
  const restoredById = { ...listState.byId }
  delete restoredById.sP
  delete restoredById.sD
  delete restoredById.sPlainNew
  await act(async () => {
    listState = { ...listState, ids: listState.ids.filter(id => id !== 'sP' && id !== 'sD' && id !== 'sPlainNew'), byId: restoredById }
    listStore.set(listState)
    const nextStatus = new Map(statusStore.getSnapshot())
    nextStatus.delete('sP')
    nextStatus.delete('sD')
    statusStore.set(nextStatus)
  })
  await tapFab() // leave sheet open for section 9's Escape test
  check('sheet open after cleanup', q('[data-dmf-sheet]') !== null)
}

/* 9. Escape closes sheet and is captured before global handlers (no turn interrupt) */
let bubbleSawEscape = false
const onBubbleKey = e => { if (e.key === 'Escape') bubbleSawEscape = true }
window.addEventListener('keydown', onBubbleKey, false)
await act(async () => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
})
window.removeEventListener('keydown', onBubbleKey, false)
check('Escape closes sheet and does not bubble to global agent-interrupt handlers',
  q('[data-dmf-sheet]') === null && bubbleSawEscape === false)

/* 10. Backdrop tap closes sheet; clicking inside sheet does not */
await tapFab()
await clickBtn(q('[data-dmf-sheet]'))
check('click inside sheet keeps it open', q('[data-dmf-sheet]') !== null)
await clickBtn(q('[data-dmf-backdrop]'))
check('click backdrop closes sheet', q('[data-dmf-sheet]') === null)

/* 10b. Top-header toggle button in panel: shown <-> hidden, persists, closes sheet */
await tapFab()
const topBtn = q('[data-dmf-action="toggle-top"]')
check('first action row is back to 3 big buttons (new / prev / search), no separate toprow',
  qa('.dmf-ss-actions .dmf-ss-act').length === 3
    && qa('.dmf-ss-actions .dmf-ss-act').map(el => el.getAttribute('data-dmf-action')).join(',') === 'new,prev,search')
check('top-header toggle lives in the single footer row alongside fullscreen & hide-fab links',
  topBtn !== null && topBtn.classList.contains('dmf-ss-hidebtn')
    && topBtn.closest('.dmf-ss-foot') !== null
    && topBtn.parentElement === q('.dmf-ss-footbtns')
    && q('[data-dmf-action="hide-fab"]').parentElement === q('.dmf-ss-footbtns'))
check('footer top-header toggle in hidden state reads 「展开顶部」',
  topBtn !== null && topBtn.getAttribute('data-top-hidden') === '1' && topBtn.textContent.trim() === '展开顶部')
check('panel has no 「切换会话」 title text and no toprow container',
  q('.dmf-ss-titlebar') === null && !q('[data-dmf-sheet]').textContent.includes('切换会话'))
await clickBtn(topBtn)
check('tapping toggle-top shows top (removes marker), persists "shown", closes sheet',
  document.documentElement.hasAttribute('data-mobile-top-hidden') === false
    && window.localStorage.getItem('dsh-mobile-flow:top-header') === 'shown'
    && q('[data-dmf-sheet]') === null)
await tapFab()
check('reopened panel shows footer top toggle in shown state (「隐藏顶部」)', q('[data-dmf-action="toggle-top"]')?.getAttribute('data-top-hidden') === '0' && q('[data-dmf-action="toggle-top"]')?.textContent.trim() === '隐藏顶部')
await clickBtn(q('[data-dmf-action="toggle-top"]'))
check('tapping toggle-top again hides top and persists "hidden"',
  document.documentElement.getAttribute('data-mobile-top-hidden') === '1'
    && window.localStorage.getItem('dsh-mobile-flow:top-header') === 'hidden')

/* 11. Page-level escape hatch hides FAB for this page without persisting off */
await tapFab()
await clickBtn(q('[data-dmf-action="hide-fab"]'))
check('「本次隐藏悬浮钮」removes FAB and sheet immediately', q('[data-dmf-fab]') === null && q('[data-dmf-sheet]') === null)
check('page hide does NOT persist off to localStorage (refresh recovers)',
  window.localStorage.getItem('dsh-mobile-flow:session-switcher') === null)
check('page-level FAB hide also releases top-header hide (never locks user out)', document.documentElement.hasAttribute('data-mobile-top-hidden') === false)

/* 12. Persistent off override + desktop default gate */
await act(async () => { window.localStorage.setItem('dsh-mobile-flow:session-switcher', 'off'); window.dispatchEvent(new window.Event('dsh-mobile-flow:switcher-pref')) })
check('localStorage off override keeps FAB hidden', q('[data-dmf-fab]') === null)

await act(async () => { window.localStorage.removeItem('dsh-mobile-flow:session-switcher'); device.narrow = false; device.touch = false; window.dispatchEvent(new window.Event('resize')) })
check('mouse desktop (wide + non-touch) hides FAB by default', q('[data-dmf-fab]') === null)

await act(async () => { window.localStorage.setItem('dsh-mobile-flow:session-switcher', 'on'); window.dispatchEvent(new window.Event('dsh-mobile-flow:switcher-pref')) })
check('explicit localStorage on forces FAB on desktop for testing', q('[data-dmf-fab]') !== null)
check('top header marker active while switcher enabled and topHidden=true', document.documentElement.getAttribute('data-mobile-top-hidden') === '1')

/* 13. Unmount cleans up DOM and stylesheet */
await act(async () => { root.unmount() })
for (const d of disposers.splice(0).reverse()) { try { d() } catch {} }
check('unmount removes switcher DOM, stylesheet and restores top header', mountEl.childElementCount === 0 && qa('style[data-plugin="dsh-mobile-flow-switcher"]').length === 0 && document.documentElement.hasAttribute('data-mobile-top-hidden') === false)

if (failures.length > 0) {
  console.error(`\nFAILED (${failures.length}): ${failures.join(' | ')}`)
  process.exit(1)
}
console.log('==== ALL CHECKS PASSED ====')
