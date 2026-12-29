# AGENTS.md — instructions for AI agents working in this repository

You are contributing to **dsh-mobile-flow**, a DeepSeek Harness (DSH) Web UI plugin that fixes the mobile composer: on narrow viewports and on any touch device the composer scrolls with the page, draft input becomes a native textarea hardened for ArkWeb/Android IMEs, and the send button follows the field content. `README.md` explains behaviour and user-facing options; this file is the repository guide.

Everything here is **project-portable**: do not write local machine facts (paths, ports, host versions, service commands, device inventories) into this repository. The developer's private deployment notes live outside the repository.

## Layout

```
lib/index.js        host half (bundles only; no build step)
lib/client.js       browser half: __ModuleLoader__ closure factory, hand-written, no build step
cordis.patch.yml    bundle insert row
test/               node:test-style jsdom tests (takeover / input gate / overlay view / session switcher)
README.md / README.zh.md   user docs (keep both in sync when behaviour changes)
```

Both `lib/` files are shipped source (not generated). There is no build script.

## Hard constraints

1. **Zero DOM churn while typing**: the textarea owns its text during typing and commits to the input machine only at commit points (Enter, blur, outside tap, page hide, unmount, or a typed `/`/`@` trigger). Never mirror drafts back into a focused field, and never rewrite the hidden stock editor.
2. **Always keep an escape hatch**: anything that takes over stock UI must be revertible from the page itself (the `输入法✓/✗` chip + `localStorage` / URL overrides documented in README). Mobile layout must stay usable on ArkWeb (HarmonyOS) and Android IMEs.
3. **Hot-update friendly**: browser-half changes must take effect on a page refresh; never require users to clear caches. Only changes that require a new bundle reload should need a host restart.
4. **Core files first**: keep slot contracts and selectors aligned with the installed DSH product (slot `conversation.input.overlay`, stock composer DOM); avoid patching product source.
5. Tests run the real shipped `lib/client.js` in jsdom, because a broken entry renders nothing visible. Do not add a build step that changes that contract.

## Development loop

```bash
npm install --no-save jsdom react@18 react-dom@18   # test dependencies
npm test                                           # node test/takeover.test.mjs && node test/input-gate.test.mjs
```

For live probes (`test/probe-live.mjs`, `test/probe-send.mjs`) you need a running DSH Web instance and a launch token; see README「Development」. Keep tests deterministic and offline where possible.

## Docs discipline

When behaviour, options (`localStorage` / URL flags), slot contracts or compatibility notes change, update `README.md` and `README.zh.md` in the same commit. Commit messages use Chinese (e.g. `v0.8.2 适配 DSH 0.2.2：…`). Keep user-facing text free of developer machine specifics.
