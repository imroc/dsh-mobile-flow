# dsh-mobile-flow

**English** | [简体中文](README.zh.md)

Three mobile improvements for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (dsh) Web UI:

1. **In-flow composer** — on narrow screens (≤720px) the input bar and AI confirmation cards scroll with the page instead of pinning to the viewport floor, so swiping up gives the message transcript the full screen back.
2. **Native input takeover** — on narrow screens **and on any touch device** (a large tablet included) the draft surface becomes a native `<textarea>`, sidestepping the Lexical contenteditable IME flow that swallows text on Android/HarmonyOS keyboards (voice input most of all).
3. **One-handed session switcher** — on narrow or touch devices a draggable floating button on the right edge opens a half-height bottom sheet of recent sessions with live status dots, one-tap switch-back (⇄), on-demand search and a top-header visibility toggle, so switching sessions never requires reaching the top-left corner with one thumb; the top header stack is hidden by default to give the transcript more room.
4. **Browser auto-fullscreen** — on narrow/touch devices, your first tap anywhere on the page automatically enters browser fullscreen (asking the browser to hide its address bar and bottom toolbar), with a manual 「全屏 / 退出全屏」 button in the panel footer.

A client-side style overlay plus slot components. No product source is modified; removing the plugin restores the stock behavior exactly.

## The problems

### 1. The composer is pinned to the bottom of the screen

The stock Web UI pins the composer seat with `position: sticky; bottom: 0`. That seat hosts not only the input bar but also the interactive cards the AI raises mid-conversation — `ask_user_question` option cards, approval prompts, plan review. On a phone all of them stay glued to the bottom of the screen, permanently eating a chunk of the viewport while you scroll back through replies.

### 2. Mobile IMEs clear text you already typed

The stock composer's text surface is a **Lexical contenteditable** (`createEditor` + `registerPlainText` in `packages/client/ui-conversation`). Android IMEs — voice keyboards above all — drive composition through Chrome's `InputConnection → beforeinput("insertCompositionText")` recomposition flow, and a framework editor answers those events by writing its own state back into the DOM. The text being composed, and on recomposition text already committed, gets wiped. A native `<textarea>` is edited by the platform itself and never enters that fight, which is why the same IME behaves in an ordinary textarea comment box.

### 3. Reaching the top-left to switch sessions one-handed

On a phone the session list entry sits at the top-left, out of a right thumb's reach, while both physical screen edges are the OS back-swipe gesture zones (DSH Web itself ships no edge-swipe drawer gesture). A draggable session-switcher button on the right thumb zone opens a bottom-half sheet where every row sits inside the thumb arc.

### 4. Browser bars eat vertical space and manual fullscreen is buried in menus

Phone browsers show an address bar and bottom toolbar by default. On Huawei Browser (HarmonyOS 5.0+, browser 6.1.3.300+), native 「全屏浏览」 lives under the bottom-right ∷ menu and is exited via system back (swipe). Under the W3C Fullscreen security model, **no webpage can enter fullscreen with zero user gesture** (`requestFullscreen()` rejects with `NotAllowedError` on page load).

This plugin therefore uses **enter on first tap + never re-trap after a deliberate exit + back out when ineffective**: it never calls fullscreen on load, and instead requests fullscreen synchronously inside your first real tap (or non-modifier key press) on `document.documentElement`, without `preventDefault`—so your tap still does what you intended and fullscreen switches on at the same time.

## What it does

On viewports ≤720px (the same breakpoint the official question card uses) the first four are layout fixes; the rest key off **"narrow screen or touch device"** — the IME problem has nothing to do with screen size, and a HarmonyOS tablet loses typed text at 1280px just the same (user report 2026-10-05: MatePad + Doubao voice input):

1. **The composer seat joins the document flow** — input bar and confirmation cards now live at the end of the transcript. Swipe up and they scroll out of view; the transcript becomes full-screen.
2. **Short conversations still dock to the bottom** — when the transcript is shorter than one screen, the message area stretches so the composer stays flush with the viewport floor, visually identical to the stock behavior. Long conversations get the full-screen treatment.
3. **Floating controls re-anchor** — the back-to-bottom button and turn navigator no longer reserve height for the sticky seat and sit close to the viewport floor again.
4. **Slim edges** — the content-layer paddings that keep the transcript, header, input card, and confirmation cards well off the screen edges (16–32px per side) shrink to a slim 4px side inset (8px top), reclaiming most of the wasted width without the cramped feel of full-bleed. The page shell itself never adds whitespace; the gaps come entirely from these paddings.
5. **No auto-focus on session switch** — the stock UI returns focus to the input box on every mount / session switch (a desktop convenience), which pops the on-screen keyboard over half the screen on phones (and is just as unwelcome on a tablet). Narrow viewports and touch devices swallow that programmatic focus; tapping the input box still focuses it normally.
6. **Workspace row actions always visible** — the trailing buttons on workspace and session rows (the ⋯ menu with rename/delete and the ＋ for a new session in that workspace) surface on hover only; touch has no hover, so narrow viewports and touch devices show them whenever the sidebar list is rendered.
7. **Native input takeover** — narrow screens and touch devices are taken over by default (a mouse-driven desktop is left alone); the draft surface is drawn by a native textarea whose metrics match the stock box exactly (geometry is measured from the live composer every frame the card relayouts). Enter still performs the official send gesture (including `/` menu arbitration and the busy-Enter policy), file pastes are forwarded to the official attachment intake, and locked states follow the product's own editability gate.
8. **The send button follows the field** — as soon as the field holds text, the send button reads as enabled (a live blue circle instead of the disabled grey one) and one tap sends it (queue/steer while a turn streams), with the tap's own trailing `click` swallowed so the product can never read that same tap as an interrupt (v0.8.1). While typing that state is painted by pure CSS with **zero DOM writes**, so the "no DOM movement while typing" invariant stands.
9. **The switch is not a phone control** — the tool-row 「输入法✓/✗」 chip renders on every viewport, so a large tablet always has a one-tap say in this; it is also the fallback for a device the default gate fails to recognise as touch.
10. **One-handed session switcher (draggable FAB + half-height bottom sheet; on by default on narrow or touch devices)**:
    - **Entry**: a 40×40 list-switch floating button on the right edge (default placed clear of the composer card and of the bottom context-meter row). **Tap** opens/closes the panel; **press and drag vertically** moves it (touch movement over 8px counts as drag; position persists in localStorage). A small count badge appears when other sessions await input or have unread completions.
    - **Sheet**: a bottom sheet about 56% of viewport height that **never auto-focuses an input or pops the IME on open**. Three large buttons on top: 「＋ 新会话」 (official new-session flow), 「⇄ 上一个」 (subtitle shows the target session's title; tap again to switch back), 「搜索」 (tap to focus and raise the IME; live title/workspace filtering; Enter opens the first match).
    - **List**: current session first with a ✓, the rest ordered by local MRU (most recently opened first, never hidden inside collapsed workspaces). Each row shows a status dot (pending / spinning running ring / failed unread / completed unread, with running sub-agent counts), title, owning workspace and relative time. Visibility matches the stock sidebar: sub-agent, side, archived and non-current blank draft sessions are hidden.
    - **Status-priority ordering (current session always first)**: the list is ordered **Current › Pending › Running › Unread result › Plain**. ① The current session is pinned to row 1 (even if it is itself running or awaiting input). ② Pending (`pendingInteraction`: approval / question / plan review, orange dot) comes first because it needs your decision to proceed. ③ Running (`running`, spinning blue ring) comes next. ④ Unread results (`completionFailed` red dot / `completionUnread` green dot) follow. ⑤ Plain sessions with no status come last. Inside each tier, sessions sort by most-recently-opened (MRU) first, then `updatedAt` descending for ones not in MRU (matching `dsh-command-palette`'s tier-then-MRU convention). No caption line is rendered above the list—the space is left entirely to session rows. Status reordering never breaks 「⇄ 上一个」: `prev` is computed on an MRU-ordered copy before status sorting, so it always points to the non-current session you just left (even if row #2 is a pending session).
    - **Top-header toggle (hidden by default)**: lives as the first small link button in the bottom footer — 「展开顶部」 when hidden, 「隐藏顶部」 when shown — sharing one row with 「全屏 / 退出全屏」 and 「本次隐藏悬浮钮」 so it takes zero extra vertical space. One tap toggles the header and closes the sheet immediately so the reclaimed space is visible at once; the choice persists in localStorage. It hides DSH's native session `<header data-window-drag>` (title, tool row, 「对话/轨迹/…」 tabs) and the floating `[data-shell-leading]` seat, and—when `@wenbin_wb/dsh-bridge` is installed—collapses its fixed `.dsh-mobile-app-header` together with its 52px layout reservation by overriding `--dsh-mobile-header-h` to `0px` (all selectors use stable `data-*` attributes or the fixed bridge class name; works without bridge too). On a 390×844 viewport the transcript scroller grows from `y=138, height 706px` to `y=0, height 844px` (+138px).
    - **Lockout-proof linkage**: the `data-mobile-top-hidden` attribute on `<html>` is applied only while the switcher is enabled and top-hide is active. Disabling the switcher, using the footer's page-hide button, widening to a mouse desktop, or unmounting the plugin **always restores the top header** automatically.
  - **Browser auto-fullscreen (default on narrow/touch, independent of the session-switcher toggle)**:
    - **In-gesture synchronous request**: listens in capture phase for `click` / `touchend` / `keydown` (skipping modifiers, key repeat and IME composition) and synchronously calls `document.documentElement.requestFullscreen({ navigationUI: "hide" })` (with `webkitRequestFullscreen` fallback). Never wrapped in `setTimeout` (would lose transient user activation), never `preventDefault` (never swallows your tap). Targets `<html>` so `:root` CSS variables, portals and `position: fixed` keep working.
    - **Never re-traps after a deliberate exit**: once you exit fullscreen yourself (swipe system back, Esc, or the footer exit button), `manualExitDone` becomes true and subsequent taps in this page load **never force you back into fullscreen**. Exits caused by app backgrounding (`visibilityState === "hidden"`) or soft-keyboard popups (input focused) are NOT treated as deliberate, so the next tap after returning/closing the keyboard restores fullscreen.
    - **Automatic back-out when ineffective**: 450ms after an auto-enter, checks whether `window.innerHeight` grew by ≥20px (or already filled the screen). If the browser only set a DOM fullscreen flag without hiding its bars, the plugin **calls `exitFullscreen()` to revert** and stores `sessionStorage["dsh-mobile-flow:fs-ineffective"]="1"` so auto stops nagging in this tab (manual button still works anytime).
    - **Panel manual button**: the footer shows 「全屏 / 退出全屏」 on the same row as 「本次隐藏悬浮钮」 (zero extra height), toggles fullscreen and closes the sheet, with label synced to `fullscreenchange`.
    - **Controls & diagnostics**: `localStorage.setItem("dsh-mobile-flow:auto-fullscreen", "off")` disables (`"on"` forces including desktop; remove key for default). One-shot URL `?dsh-mobile-fullscreen=off` / `?dsh-mobile-fullscreen=on`. Inspect live state with `window.__dmfFsManager.getDiag()` (`active`, `innerHeight`, `nativeChromeHidden`, `manualExitDone`, `ineffective`, `attempts`, `lastError`).
    - **Switch & dismiss**: tapping a row calls the official `uiWorkspace.openSession` navigation and closes the sheet (blurring any input so the IME drops). Dismiss by tapping the backdrop, the × button, or Escape (captured so Escape never reaches global "interrupt running turn" handlers). A footer button 「本次隐藏悬浮钮」 hides the FAB for this page only — a refresh always brings it back.

**A mouse-driven desktop is completely unaffected** (a touch device is taken over however wide it is — that is the point of this change).

## How it works

The plugin ships a browser half (`exports["./client"]`, declared via `dsh.client.platform: "web"`), discovered by the client-modules scanner and loaded from the boot manifest.

- **Layout half**: one `<style>` tag with `@media (max-width: 720px)` overrides, removed on unload — fully reversible. All selectors target the product's stable `data-*` attributes (`data-composer-seat`, `data-conversation-scroll`, `data-phase`, `data-slot`), never CSS-Modules-hashed class names. The sticky-to-static switch and the `--dsh-composer-height: 0px` re-anchor are guarded by the plugin-owned `data-mobile-in-flow-view` marker on `[data-conversation-scroll]`. A small DOM guard sets that marker only when the active View is an ordinary in-flow view: it leaves composer-overlay views alone, recognising both the ≤0.3 `data-conversation-composer-overlay` attribute and the 0.4 contract where an overlay View extends under the composer with a negative bottom margin (the marker is dropped before probing so the plugin's own height override cannot hide it). This keeps trajectory, stats and other overlay Views on the official sticky seat with their real `--dsh-composer-height` clearance.
- **Input half**: registered into the official `conversation.input.overlay` slot (a session-scope seat inside the composer card) with the standard props it carries (`useInput` / `inputActions`). Every keystroke is mirrored into the official input machine (`conversation.input.for(ctx).setDraft`), while the read side subscribes to the same store's live snapshot — so the send button, placeholder, `/` trigger pipeline, attachments and draft persistence all keep working, with no stale-render race to clobber fast typing. The Lexical editor keeps its layout box (hidden, never removed) because that box is what sizes the card for the mirrored draft.
- **Session switcher half**: registered into the root-level `shell.overlay` slot (independent of whether the composer has scrolled off screen), injecting and removing its own `<style>` tag with mount/unmount. `sessions.list`, `workspaces.list` and `uiSession:sessionStatus` are read via `ctx.get(name)` (Cordis `ReflectService.get` reads the service store directly without the `inject` requirement) — **never** fall back to `ctx[name]`, which goes through the context Proxy `without inject` check or returns a namespace accessor proxy that throws on the next property read. Navigation uses only `ctx.uiWorkspace.openSession(id)` and `ctx.uiWorkspace.startSession()`. MRU order is kept in localStorage (`dsh-mobile-flow:session-mru`).
- **Scope**: the takeover owns the surface in `plain` and `sending`. `sending` is the 0.2.2 phase where a just-sent draft stays in a read-only editor until the Host accepts it; keeping the takeover there (with the field read-only, the draft clearing only on acceptance) is what stops every send from unmounting the textarea and dropping focus to `<body>` — otherwise each message costs a fresh tap. A claim (a `/` command picked from the menu, adjudicating, submitting) hands the surface straight back to the stock editor — command tokens and chips are state a plain-text mirror cannot reproduce.

## Requirements

- DeepSeek Harness Web profile (`dsh web`), any recent release (verified through `0.4.0-rc.1`)
- Selectors and slot contracts verified against 0.1.2-rc.1, 0.1.5-rc.1, 0.2.0-rc.2, 0.2.2-rc.1 and 0.4.0-rc.1 (0.2.0 on 2026-10-04, 0.2.2 on 2026-11-05, 0.4.0-rc.1 on 2026-12-27, using the shipped client bundles plus the running 0.4.0-rc.1 page); they target product slot contracts that are stable within a version line but may need small updates after a major product revamp

## Install

### From npm

```sh
dsh plugin --profile web add dsh-mobile-flow
```

### From GitHub

```sh
dsh plugin --profile web add github:imroc/dsh-mobile-flow
```

Restart `dsh web`, then refresh the browser page.

## Overrides (optional)

The native takeover is on by default **on narrow viewports and on any touch device** — screen size is not the criterion. To override it — for instance to exercise it on a desktop browser:

```js
// Browser console, same origin, persists
localStorage.setItem("dsh-mobile-flow:input", "off");    // never take over
localStorage.setItem("dsh-mobile-flow:input", "on");     // always take over (any viewport, desktop included)
localStorage.setItem("dsh-mobile-flow:input", "force");  // same as "on" (what the URL flag =1 writes)
localStorage.removeItem("dsh-mobile-flow:input");        // back to default: narrow or touch
```

The easier route is the 「输入法✓/✗」 chip in the tool row: it reports **what this device is actually doing** (not the stored preference), and one tap flips between "always" and "never".

One-shot override: `?dsh-mobile-input=1` (force) / `=0` (off).

Diagnostics have their own persisted switch (the tool-row 诊断 button writes it; no URL typing needed):

```js
localStorage.setItem("dsh-mobile-flow:diagnostics", "bench");  // device test bench
localStorage.setItem("dsh-mobile-flow:diagnostics", "debug");  // event panel
localStorage.removeItem("dsh-mobile-flow:diagnostics");        // off
```

Growth policy (`commit` by default: resize at commit points only):

```js
localStorage.setItem("dsh-mobile-flow:growth", "live");  // per-keystroke growth (v0.5.2 behaviour, for A/B)
localStorage.setItem("dsh-mobile-flow:growth", "none");  // always the floor height
localStorage.removeItem("dsh-mobile-flow:growth");       // back to default
```

The session-switcher FAB defaults to **on for narrow viewports or touch devices** (hidden on mouse desktops):

```js
localStorage.setItem("dsh-mobile-flow:session-switcher", "off"); // disable the switcher FAB entirely
localStorage.setItem("dsh-mobile-flow:session-switcher", "on");  // force-show even on a mouse desktop (debugging)
localStorage.removeItem("dsh-mobile-flow:session-switcher");     // back to default: narrow or touch

// FAB height on the right-hand track (0~1; dragging writes it automatically)
localStorage.removeItem("dsh-mobile-flow:session-fab-pos");      // reset to default height (after reload)

// Top header visibility (default hidden on narrow/touch; "shown" shows by default)
localStorage.setItem("dsh-mobile-flow:top-header", "shown");   // show top header by default
localStorage.setItem("dsh-mobile-flow:top-header", "hidden");  // hide top header (default)
localStorage.removeItem("dsh-mobile-flow:top-header");         // clear preference back to default (hidden)
// Local MRU list — normally never needs manual clearing
localStorage.removeItem("dsh-mobile-flow:session-mru");
```

One-shot URL flags: `?dsh-mobile-switcher=off` / `?dsh-mobile-switcher=on`, and `?dsh-mobile-top=show` / `?dsh-mobile-top=hide` for the top header. Tokenized launch URLs have their query rewritten by the shell before plugins apply, so prefer localStorage or the sheet's footer hide button (which always restores on refresh).

## Verify

Open a session on a phone (or a desktop DevTools window narrowed to ≤720px) — **a tablet works the same at any width**:

- Swipe up a few screens: the input bar and confirmation cards scroll away with the messages.
- The draft surface should be a native textarea (the page carries `[data-mobile-input]`). Type with an IME or voice input: text must not be cleared.
- Send with the send button or Enter (same gesture as the stock composer).
- Send-button state: **with text in the field the button is live** (the grey→live flip follows the field's content); one tap sends one message, first tap included.
- The tool row shows **one chip**, 「输入法✓」(the escape hatch); a 600 ms long press on it calls out the 「诊断」 chip.
- On 0.2.0 the first load of a fresh browser profile shows the product's 「预览版说明」 preview notice; acknowledge it (继续) before verifying — it takes focus and paints over the composer, so nothing under it can be typed into.
- The v0.6.0 regression to watch: **no layout movement while typing** — the field's height stays put until focus
  leaves, and only then follows the content.
- Widen the window: the stock behavior returns on a **mouse-driven** desktop; a tablet/phone stays taken over however wide it gets (the tool row keeps the 「输入法✓」 chip).
- Session switcher: tapping the right-edge FAB toggles the sheet while dragging only moves the button; opening the sheet never pops the IME; 「⇄ 上一个」ping-pongs between two sessions; tapping a row switches and closes; the footer hide button brings both the FAB and the top header back on refresh; mouse desktops never see the FAB or lose their top header by default; row 1 is always the current session and remaining rows have non-decreasing `data-status-rank` (statused sessions ahead of plain ones) while 「⇄ 上一个」 still returns to the session you just left.

## Update discipline (this plugin's convention)

1. **Hot updates only**: after a change, **a page refresh is enough** — never make the user clear caches. Client bundles are served `immutable`, but the rev is recomputed from the artifact file's mtime/size by the client-modules HMR watch (measured 2026-10-06: new code served in a fresh page with no `dsh web` restart); only a disabled watch needs a restart.
2. **Always keep an escape hatch**: anything that takes over stock UI behaviour must be revertible from the page itself (see the 输入法✓/✗ button below), so a bad build never blocks normal use.

## Compatibility hardening (v0.5.1 / v0.5.2 / v0.6.0, after HarmonyOS / ArkWeb feedback)

The first release broke on **HarmonyOS 7's built-in browser (ArkWeb)**: taps rarely opened the keyboard, and only
one character could be typed. Both are addressed:

1. **Taps not reaching the field** — a paint/hit-order bug: the stock input row lives in `.grow`
   (`position: relative`) which comes *after* our overlay seat in DOM order, so at equal stacking level it painted
   (and hit-tested) above the textarea; a `document.elementFromPoint` probe hit the stock container at 3 of 5 sample
   points inside the input box. Fixed with `z-index: 5` + an opaque seat background, `pointer-events: none` on the
   hidden row, and a capture-phase `pointerdown` on the card that focuses the field for taps anywhere inside it.
2. **One character then nothing** — two defences: the DSH-side draft is never written back into a *focused* field
   (that write resets an IME session; only a committed-send clear is applied), and the stock editor is taken out of
   the focus/IME candidate tree (`inert` + `aria-hidden`, with a `focusin` guard for engines without `inert`);
   geometry writes are idempotent and the field declares `user-select: text` / `touch-action: manipulation`.

**v0.5.2 (second round of HarmonyOS feedback)**: with the takeover on, the keyboard closed after every character. Cause: mirroring the draft on **every keystroke** re-rendered the composer card and made Lexical rewrite the hidden editor's DOM — a strict engine drops the IME when the editing surface churns. Now:

- **zero DOM churn while typing**: the field owns its text and only commits to the machine at commit points — Enter, blur, any tap outside the field (toolbar/send), page hide, unmount — plus immediately when a `/` or `@` trigger character is typed (the menus need the machine).
- **the field grows itself**: the textarea autosizes (cap from the product's own 14-line token, floor read from the stock `min-height`: 36px docked / 52px hero) and a matching `min-height` floor is put on the stock row's box, because the absolutely positioned seat cannot make the card grow; it shrinks back after a send clears the draft.
- **send-button bridge**: the stock send button is disabled while the machine draft is empty, so a tap outside the field commits first and, if that commit enabled the button, the tap is replayed onto it (one tap = send).
- the stock editor is additionally forced to `contenteditable="false"` next to `inert` + `aria-hidden`, so the IME can only ever target the textarea; while the field is focused the seat never moves, the hidden scroller is left alone, and geometry is rounded to whole pixels (no sub-pixel style churn).

**v0.6.0 (third round of HarmonyOS feedback, current)**: taking the mirror off the typing path was still not
enough — the **per-keystroke geometry writes** were the trigger. `autosize` set the field to `height: 0px` on every
key, read `scrollHeight`, wrote the height back (the focused editable collapsed once per keystroke), and the seat
re-aligned itself to the card's box. The rule is now absolute: **while the field has focus the plugin performs zero
DOM writes**.

- **one fixed height while typing**: the field keeps the product's own floor (36px docked / 52px blank-session hero)
  and scrolls internally;
- **only commit points touch the DOM**: blur, Enter, page hide, unmount, phase flips — that is when measurement,
  re-alignment and chrome syncing (placeholder, read-only) happen. Measurement is non-destructive (the
  `height: 0px` probe is gone); after blur the field grows to its content, keeps the stock row's `min-height` in
  step, and shrinks back when a send clears the draft (the committed send is the only write performed on a focused
  field — it follows an explicit user action);
- **uncommitted text can no longer be wiped by an empty draft**: the machine draft is stale by design while typing,
  so an empty publish is no longer read as "the user cleared the field";
- **the diagnostics panel stops perturbing what it measures**: lines land in a memory buffer and are painted only on
  blur, on demand, or on a keyboard transition — the old panel wrote the DOM on every event, making it a suspect in
  the very bug it reported;
- **keyboard transitions become facts**: window / visualViewport height changes (how ArkWeb reports the on-screen
  keyboard) are timestamped next to the input events.

**v0.6.1 (fourth round, the slash case)**: on the device only ONE case still dropped the keyboard — a draft
starting with `/` (how skills are invoked by hand); plain text was already fine. The cause was the plugin's single
per-keystroke exception: `TRIGGER.test(fieldValue)` asked "does the text contain `/`", so **any draft containing a
slash mirrored the machine on every keystroke after it** — re-rendering the composer card, refreshing the command
menu and rewriting the hidden editor's DOM once per character. Now:

- **only the trigger character itself is mirrored** (typed or deleted), because the menu needs the machine; the
  characters typed after it stay in the field until a commit point;
- **nothing is mirrored mid-composition** (the trigger count captured at `compositionstart` decides at the end);
- the diagnostics panel gained **「触发符:仅触发 / 逐键 / 关」** switches to A/B this on the device (the old
  per-keystroke behaviour is one tap away, which is also how the cause was confirmed);
- the tool row gained a **「复制日志」** chip whenever diagnostics are on, and the log now records
  `CHURN while focused` lines — app-side mutations (menu, Lexical) under a live IME are logged too, so "our writes"
  and "the app re-rendering" can be told apart from a log alone.

**Known trade-off**: the slash menu still opens, but its list may not filter live while you type (the filter reads the
machine draft, which is deliberately stale until a commit point). Switch to 「触发符:逐键」 for live filtering, at the
cost of the keyboard dropping on that device.

**v0.7.0 (fifth round, the slash moment; ✅ confirmed on a HarmonyOS 7 ArkWeb device: plain typing, `/` commands and continuous input all behave)**: on the device only a SINGLE keyboard drop remained — the one at the
moment `/` is typed (everything after it is fine). The device log plus the stock-editor control (typing `/` there
keeps the keyboard) narrowed the mechanism to one thing: **republishing the draft makes the app rewrite the hidden
stock editor's DOM asynchronously** (`EDITOR childList +1`, outside our gesture), and ArkWeb drops the IME when an
editable surface changes from outside the input method. In the stock path that same DOM change IS the user's own
editing, inside the gesture, so nothing drops.

The trigger mirror is now **drop focus → land the write → take focus back**, entirely inside the keystroke's gesture:
`blur()` first (IME down), then `flushSync` (react-dom) so the re-render the write causes — editor rewrite and menu
mount — completes with nothing focused, then `focus()` to bring the IME back, still inside the gesture.

- the panel gained **「触发:重聚焦 (default) / 仅触发 (v0.6.1) / 逐键 / 关」** to A/B the strategies in one tap;
- a hidden slash-flow defect is fixed too: **picking a command from the menu now lands in the field** (the old
  "focused field ignores external writes" guard swallowed it; it now only protects UNCOMMITTED text).

**v0.7.1**: the tool row stays clean — everyday it carries only the escape hatch (**输入法✓ / 输入法✗**);
**long-press it for 600ms** to call out the **诊断** (diagnostics) button, long-press again to put it away. While
diagnostics are on, both 诊断 and 复制日志 (copy log) show up by themselves.

**v0.7.2 (phone report: tapping the input box after "new session" did nothing)**: right after a new session is
created its **workspace may not be resolved yet** — in that window the product's card is not an input at all but the
workspace **picker trigger** (`aria-haspopup="menu"`, `contenteditable="false"`, no bound editor). The takeover used
to claim it anyway and **latched** that non-editability into the native textarea's `readOnly`: tapping the box raised
no keyboard and no caret, the card's own "open the picker" tap was swallowed, so the user could neither type nor pick
a workspace — and it did **not** recover once the workspace resolved (only a session switch, i.e. a remount, did).
That is exactly the reported "first new session dead, switch away and create another and it works" pattern.

Fixes:

- The takeover now **asks the product whether the composer is a real text input** before owning it, using two
  product-owned attributes it never writes itself: `aria-haspopup="menu"` (picker trigger) and `aria-disabled="true"`
  (blocked composer / removed session / offline parent). When it is not an input, the takeover stays completely out of
  the way: no card marker, no seat, no swallowed tap — the product's own picker tap works.
- That question is answered **live** (`MutationObserver` on those two attributes): the moment the workspace resolves
  and the composer becomes a real input, the takeover attaches — no latch.
- Belt and braces: the takeover only ever writes `contenteditable="false"`, so any observed `"true"` is the product
  making its composer editable again — the field's `readOnly` is cleared then, so a latched field can never outlive
  the state that caused it.

**v0.7.3 (phone report: with the native input on, typed text left the bottom-right send button grey — it looked like nothing could be sent)**: the button is derived from the MACHINE draft, and the takeover keeps that draft deliberately stale while the user types (the ArkWeb lesson: commit points only). So the product kept believing the composer was empty and left its send button disabled at 40 % opacity. The old bridge (replay the tap on the button the commit enabled) depended on the engine re-testing that control after the pointer had already landed, which differs per engine — and under a running turn the same button wore the Stop square, so a tap could interrupt instead of send.

Two fixes:

- **The look**: the machine draft is stale, but the FIELD knows whether it holds text, and `:placeholder-shown` is the one pure-CSS value probe. While the field holds text and the machine draft is still empty, the takeover paints that button enabled (opacity 1, pointer cursor, pressed feedback) — **zero DOM writes**, the hard rule stands. Once the draft is in sync (e.g. after a commit) the button is left exactly as the product renders it.
- **The gesture**: the card's capture `pointerdown` now recognises the submit control (the trailing row's last primary button; an interruptible child's extra Stop circle renders before it) and, when a draft is still uncommitted, **takes the gesture**: commit the draft, then run **the product's own send gesture** — the same path Enter takes (slash adjudication, busy policy, steer/queue). One tap, one send, no engine timing involved. Under a running turn the button now wears the send arrow while the field holds text (the Stop square is hidden and the product's own arrow path is painted as a mask), so face and gesture agree.

**v0.8.1 (tablet re-check: "sending a message kills the session")**: the report was that sending while a turn streams
**terminates that turn** — the message lands in the pending queue instead, and 「插话发送」 (steer) is greyed out
forever (only a *running* turn can be steered), so the only way out was delete-and-resend. The cause sits in the
v0.7.3 gesture bridge: canceling `pointerdown` does **not** cancel the tap's own `click` (measured 2026-10-12, Chrome
152: a trusted `click` on that very button ~100 ms later, when the finger lifts). By then the carried submit has
emptied the machine draft, so the product reads its own button as the running turn's **Stop** control and calls
`session/cancel` — the turn the user just sent into dies with `turn/end aborted reason user`, the queued message stays
behind (`keepInbox`), exactly what the host log showed. The fix records the carried control and **swallows that one
trailing click** (same button, within 1 s) in the card's capture phase (`preventDefault` + `stopPropagation`), so one
tap is one send; a click with no carried tap in front of it still reaches the product (tapping the button with an
empty field remains the stock Stop). Verified by two new jsdom assertions plus the live page at 640×1024 and
1024×768: only `session/prompt` is sent, no `session/cancel`, the turn keeps streaming; the empty-field tap still
sends `session/cancel`.

**v0.8.2 (0.2.2-rc.1 compatibility)**: 0.2.2 adds a `sending` phase to the input machine — a just-sent draft
**stays in a read-only editor until the Host accepts it**, where 0.2.1 returns to `plain` immediately. The old
"own the surface only while `plain`" rule therefore turned every send into a release-and-retake: the textarea
unmounted, focus fell to `<body>`, and each message cost a fresh tap (not true on 0.2.1). It is also exactly the
input-surface hand-off between our textarea and the stock Lexical editor that ArkWeb handles worst. Changes:

- **The takeover now spans `sending`**: the textarea stays mounted and keeps focus, `readOnly` goes on while the
  draft waits, and acceptance clears it and restores editing — the product's own new semantics; 0.2.1 never enters
  that phase, so nothing changes there;
- **Enter is not replayed during `sending`** (the product ignores it in that phase; a replay only risked clearing
  the uncommitted mirror);
- **The "send button looks enabled" rule gained `:not([data-sending])`**, so the progress face 0.2.2 paints while it
  waits for the Host is never overwritten with our enabled-looking arrow (the attribute is absent on 0.2.1, making
  the guard a no-op);
- **Uncommitted text can no longer be swallowed by a refused draft write**: `mirrorNow()` now releases the pending
  value **after** a successful push (it used to release first, so a refused write let the next sync overwrite the
  field with an empty machine draft);
- **A missing `input` no longer defaults to `plain`** (that default happened to be the permissive one, which would
  leave the takeover released only by luck); it now means "do not take over".

**v0.8.3 (0.4.0-rc.1 compatibility)**: DSH 0.4 removed `data-conversation-composer-overlay`. A View that owns the
composer overlay (trajectory, stats, …) now extends under the composer with a negative end margin driven by
`--dsh-composer-height` instead. Without a change the old `:not(:has([data-conversation-composer-overlay]))` guard
matched every view, so the mobile rules turned the sticky seat static and zeroed the height variable under overlay
views — breaking their layout. The layout rules are now gated by the plugin-owned `data-mobile-in-flow-view` marker,
set by a small DOM guard only for ordinary in-flow views. The guard recognises both the legacy `≤0.3` attribute and
the `0.4` negative-margin contract; it removes the marker before probing so the plugin's own `--dsh-composer-height: 0px`
override cannot hide the negative margin, and re-probes only when the active view root or the seat height changes.
Verified in jsdom (`test/overlay-view.test.mjs`) and on a live `0.4.0-rc.1` page at 390×844: Chat gets the in-flow
seat; trajectory keeps the sticky seat with its normal negative margin and bottom clearance.

**Known difference left unfixed**: on hover-less devices 0.2.2 deliberately hides the row actions of a **collapsed
project row** (`@media (hover: none)` plus `[aria-expanded='false']`), while our "always show row actions on touch"
rule still surfaces them. That rule is required on 0.2.1, and `aria-expanded` exists in both versions, so there is no
safe way to tell the hosts apart — left as is (symptom: one extra action button on a collapsed project row).

**Not verified on hardware**: keeping the takeover through `sending` removes the per-send input-surface hand-off (the
ArkWeb risk), but it also means the product's own "dismiss the keyboard after sending" still cannot run under the
takeover (it needs the Lexical root to own focus, and the takeover makes that root `inert`) — whether the IME collapses
after a send is up to the engine and needs a HarmonyOS device to confirm.

**Escape hatch**: a small tool-row button (**输入法✓ / 输入法✗**, narrow viewports only) swaps back to the stock
input box and remembers the choice — no device can be left stuck.

**Diagnostics** (tool-row **诊断** button, or URL `?dsh-mobile-input=bench` / `,debug`):

- ⚠️ **a tokenized URL has its query rewritten away by the shell** (it is gone before plugins apply), so on a phone
  use the tool-row button: it persists the request in localStorage and reloads. The URL parameter works for
  cookie-authenticated (token-less) loads.
- the panel only occupies the top of the screen (variants collapsed behind 「展开变体 A-E」), so **the real composer
  field below it stays typeable — test that first**; expand the variants to localise the culprit — **A** bare textarea (normal flow, no JS writes), **B** textarea inside a `height:0`
  absolute container (the seat's shape), **C** B plus a style write per keystroke (the pre-0.6 autosize, the
  control), **D** B with logging only (the 0.6 behaviour), **E** bare textarea inside an iframe (a clean document).
  The variant followed by a `KEYBOARD ...px` line is the guilty one;
- three switches (**生产: commit / live / none**) A/B the production field's growth policy on the device itself;
- the **debug** panel records the composer's tap coordinates and hit target, focus changes, input/composition events
  and geometry writes. Both panels copy their log with one tap, and neither repaints while a field has focus (a panel
  write would pollute the very evidence it collects).

**Verified on a live page**: `test/probe-live.mjs` drives the real app over CDP (390x844) and asserts, among other
things, that **typing writes nothing to the page DOM**.

**v0.9.0 (one-handed session switcher)** adds the `shell.overlay` session switcher. Live Chromium verification on a 390×844 mobile viewport with real CDP touch events (`Input.dispatchTouchEvent`) caught two platform behaviours that jsdom cannot reproduce, both now covered by regression tests:

1. **Cordis namespace accessor proxies throw outside `ctx.get`**: `ctx.get("uiSession")` reads the service store directly and returns `undefined` (namespace accessors live in `reflect.props`, not `store`), so falling back to `ctx["uiSession"]` returns a `NamespaceHandler` proxy that throws `cannot get property "uiSession:sessionStatus" without inject` later when the component reads `.sessionStatus`, crashing the slot entry. Fix: always call `ctx.get("<exact service key>")` (e.g. `"uiSession:sessionStatus"`) and never fall back to `ctx[name]`. Unit tests wrap `ctx` in a strict Proxy that throws on undeclared property reads.
2. **Touch-synthesized `click` fires in a later task than `setTimeout(0)`**: toggling the sheet in `pointerup` and clearing a suppress-click flag with `setTimeout(0)` let the browser's delayed synthesized `click` immediately toggle the just-opened sheet closed. Fix: taps are handled **only in `click`**; pointer handlers only drag and set a one-shot drag flag consumed by the trailing `click` (with a 500 ms safety expiry). Tests dispatch `click` asynchronously after a timeout.

**v0.12.0 (browser auto-fullscreen)** adds `getFsManager()` (lifecycle owned via `ctx.effect` with refcounted global listener cleanup, decoupled from the session-switcher toggle), first-gesture synchronous `<html>` fullscreen requests, deliberate-exit lockout prevention (`manualExitDone`), keyboard/background exemptions, `innerHeight` auto-backout with `sessionStorage` suppression, and a footer toggle button, covered by `test/fullscreen.test.mjs` (6 isolated child-process JSDOM scenarios with a strict `NotAllowedError` activation mock).

**v0.12.1 (top toggle moved to footer, 3 big action buttons)** restores the first row to three equal-width large buttons (`＋ 新会话` / `⇄ 上一个` / `搜索`, `116.7px` wide on a 390px viewport with 14px labels), and moves the top-header toggle into the footer as the 「展开顶部 / 隐藏顶部」 text link alongside fullscreen and page-hide on the same 36px-tall bar.

**v0.11.1 (compact panel chrome)** removes the 「切换会话」 header title, the separate top-toggle row and the sort-order caption row. A single 28px slim bar holds the centered grab handle and an absolutely-positioned close × button, followed immediately by one row of four equal buttons; the session list starts ~85px below the sheet top (down from ~182px, ~97px reclaimed, fitting 6 full rows on 390×844).

**v0.11.0 (status-priority ordering)** computes `prev` from an MRU-ordered copy before status sorting (keeping 「⇄ 上一个」 ping-pong intact), then sorts rows by `current desc, statusRank asc, mru/updatedAt` (`statusRank`: pending=0, running=1, failed/done=2, idle=3, exposed as `data-status-rank`).

**v0.10.0 (top-header visibility toggle, hidden by default)** adds the panel row toggle (`localStorage["dsh-mobile-flow:top-header"]`, URL `?dsh-mobile-top=show|hide`), hiding the native session header, `[data-shell-leading]` and—via `--dsh-mobile-header-h: 0px`—`dsh-bridge`'s fixed mobile header and its 52px offset. The `<html>` marker is managed inside a React effect gated on `enabled && !hiddenPage && topHidden`, so every escape path (switcher off, page-hide FAB, desktop viewport, unmount) restores the top header.

## Known limits

- While the takeover is active, inline chip/decoration rendering inside the draft (e.g. `@` reference decorations) is not shown; entering a command claim switches back to the stock editor automatically.
- Pasting an image is implemented by forwarding the paste to the official attachment intake; browsers that refuse a constructed paste event fall back to the paperclip picker.
- IME candidate/assist behavior itself belongs to the system keyboard and is outside the plugin's control.
- **While a turn streams and the field holds uncommitted text**, that button means Send (queue/steer) and no Stop affordance is offered — clear the field to interrupt. This matches the product's own choice of Send as the primary action whenever a draft exists.
- With the top header hidden, switch views (Chat/Trajectory tabs) by tapping the FAB and tapping 「展开顶部」 in the bottom footer (the sheet also offers a direct 「＋ 新会话」 button).
- The switcher deliberately binds **no screen-edge swipe gestures** (OS back-swipe zones cannot be reliably overridden). The MRU order lives in the current browser's localStorage and does not sync across browsers/devices. Non-current blank drafts follow the stock visibility rule and are hidden from the list.

## Development

```sh
npm install --no-save jsdom react@18 react-dom@18
node test/takeover.test.mjs      # runs the real client bundle in a jsdom composer card
node test/probe-live.mjs <token> # live app: takeover contract + diagnostics switches (CDP, 390x844)
node test/probe-send.mjs <token> # live app: the send button's look, one-tap send, the running turn
node test/session-switcher.test.mjs # jsdom: session-switcher FAB & sheet (tap/drag/search/ping-pong/escape hatches)
```

The launch token comes from `journalctl --user -u dsh-web | grep -o 'token=[A-Za-z0-9_-]*' | tail -1`
(a new one per restart; the probes spend it on their first navigation).

The test boots the shipped `lib/client.js`, renders the slot entry through React against a
composer-card DOM, and asserts the render path, the draft mirror (typing / IME composition /
machine-side writes), the Enter gesture, and the phase gate that hands the surface back to the
stock editor. It exists because a broken entry renders nothing visible — only a console error.

## Rollback

- Bundle install: `dsh plugin --profile web remove dsh-mobile-flow`
- Manual: remove the dependency and the `dsh.profile.bundles` entry, restart `dsh web`
- Temporarily: `localStorage.setItem("dsh-mobile-flow:input", "off")` and refresh (turns off the native input only; the layout fixes stay)
- Session switcher only: `localStorage.setItem("dsh-mobile-flow:session-switcher", "off")` and refresh

No product source is modified; upgrades do not overwrite it.

## License

MIT
