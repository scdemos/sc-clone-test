---
name: ew-extension-builder
description: Build a new Adobe Experience Workspace (EW) right-rail extension or upgrade an existing extension to GA/Eng standards using DA_SDK (da.live/nx/utils/sdk.js) and the nx2 Spectrum 2 design system. Use when creating, refactoring, styling, securing, testing, or registering an Experience Workspace side-rail plugin.
---

# Experience Workspace Extension Builder

Build or upgrade zero-build Experience Workspace (EW) right-rail extensions so they match native `nx2` Spectrum 2 panels, handle all `DA_SDK` capabilities safely, and ship cleanly to customer/demo orgs.

Read the linked reference files in `docs/` as needed — do not invent undocumented SDK methods, CSS classes, or icon paths.

## Step 1: Scope & Data Boundary

1. Confirm what the extension needs to access:
   - **DA & AEM Admin only:** Use `actions.daFetch` from `DA_SDK` (no API keys required; EW injects IMS auth automatically).
   - **External SaaS / AI API:** Keep user credentials in browser `localStorage` on the extension's own origin (never in DA config sheets).
   - **Upgraded EW assistant (optional chat integration):** Read [docs/security-and-assistant.md](../../docs/security-and-assistant.md) before touching DA `skills` or `mcp-servers` sheets. Do not put API keys or `Authorization` headers in `mcp-servers` (they are ignored by the upgraded assistant and exposed to readers).
2. Decide extension folder name under `tools/<name>/` (lowercase kebab-case, matching `.hlxignore` and registration URLs).

## Step 2: Scaffold Clean Module Separation

Copy or adapt `tools/extension/` from [AEMXSC/ew-extension-starter](https://github.com/AEMXSC/ew-extension-starter) (this repo's extension lives in `tools/bynder/`), preserving small, focused ES modules (no bundler, no runtime npm dependencies):

| File | Responsibility |
| --- | --- |
| `<name>.html` | CSP `<meta>`, exact `da-lit` import map, `nx2` CSS links, panel CSS, module entrypoint |
| `<name>.css` | Layout & panel styles using `--s2-*` tokens exclusively (`color-scheme: light dark`) |
| `<name>.js` | Bootstrap: `setConfig({ codeBase })`, load `nx2` shared components, await `DA_SDK` (with timeout fallback), mount panel |
| `panel.js` | Stateful panel UI, WAI-ARIA tabs, `popoverOpen()` render guard, focus capture/restore |
| `model.js` | Pure, Node-testable helpers (`safeUrl`, filtering, HTML block builders, formatting) |
| `ui.js` | XSS-safe DOM helpers (`el`, `icon`, wrappers for `nx-*` elements) |
| `da.js` | `DA_SDK` + `daFetch` adapter, capability checks, DA/AEM REST calls |
| `storage.js` | `localStorage` wrapper with `memoryStore()` fallback for sandboxed iframes |
| `demo-adapter.js` | Offline-auth sample data & simulated actions for standalone `?demo=1` testing |
| `icon.svg` | 20×20 S2 right-rail icon using `currentColor` |
| `img/icons/` | Bundled S2 workflow SVG sprites (`id="icon"`) used by `ui.js` and `nx2` components |

## Step 3: Build UI with `nx2` Spectrum 2

Follow [docs/spectrum-2-nx2.md](../../docs/spectrum-2-nx2.md) strictly:

1. **Head & importmap:** Load `https://da.live/nx2/styles/{styles,buttons,form,spinner}.css` before your panel CSS, and include the exact `da-lit` import map before any module script.
2. **Icon `codeBase`:** Compute `CODE_BASE = new URL('.', import.meta.url).href.replace(/\/$/, '')` and `await setConfig({ codeBase: CODE_BASE })` **before** importing `https://da.live/nx2/blocks/shared/...`.
3. **Required icons:** Always bundle `s2-icon-chevronleft-10-n.svg` (`nx-picker`), `s2-icon-search-20-n.svg` and `s2-icon-close-20-n.svg` (`nx-search`), and `s2-icon-more-20-n.svg` (`nx-menu`), plus any icons your panel uses, each containing `id="icon"`.
4. **Native S2 controls over raw HTML:**
   - Search inputs -> `<nx-search variant="field" size="m">`
   - Dropdown filters/selectors -> `<nx-picker variant="field" size="m">` wrapped in an `.ext-picker-wrap` `div` when inside flex rows (`nx-picker` uses `display: contents`)
   - View toggles -> `<nx-segmented-btn>`
   - On/off settings -> `<nx-switch size="sm">`
   - Overflow actions -> `<nx-menu>` (defer re-renders inside `select` with `setTimeout`)
   - Notifications -> `showToast()` from `nx2/blocks/shared/toast/toast.js`
5. **GA panel polish:**
   - Top-level tabs use WAI-ARIA underline tabs (`role="tablist"`, `role="tab"`, `aria-selected`, roving `tabindex`, Left/Right arrow navigation).
   - Section labels use **sentence case** (`Recent items`), not uppercase.
   - Statuses use S2 status lights (8px colored dot + concise label), not pill badges.
   - Guard full re-renders with `if (popoverOpen(root))` + a short retry timer so background updates do not destroy an open `<nx-picker>` or `<nx-menu>`.

## Step 4: Wire `DA_SDK` & Security Safely

Read [docs/ew-sdk.md](../../docs/ew-sdk.md) and [docs/security-and-assistant.md](../../docs/security-and-assistant.md):

1. Check capabilities **before** calling optional SDK actions:
   - `capabilities.liveDocument === 1 && typeof actions.subscribeLiveDocument === 'function'`
   - `capabilities.sendHTMLReplace === 1`
   - `capabilities.dragDrop === 1` (note: `makeDraggable` also falls back on older hosts when `typeof actions.makeDraggable === 'function'`)
   - `capabilities.chatTurnCompleted === 1 && typeof actions.subscribeChatTurnCompleted === 'function'`
2. Never auto-retry timed-out SDK mutations (`timeout` after 15s does not guarantee the host canceled the edit).
3. Enforce strict CSP in HTML (`default-src 'none'`, explicit `'sha256-...'` hash for the inline import map) and construct DOM with text nodes / `safeUrl()` rather than interpolated HTML strings.
4. Keep `?demo=1` working outside DA with realistic mock data so anyone can review UI and flows without IMS auth.

## Step 5: Verify

1. **Automated tests:** Run `npm test` (`node --test test/*.test.js`). Verify unit logic, CSP SHA-256 importmap hash match, and S2 icon file existence + `id="icon"`.
2. **Lint:** Run `npm run lint` (ESLint + Stylelint) and fix all errors and warnings.
3. **Standalone browser check (360×780 rail width):** Serve locally and open `/tools/<name>/<name>.html?demo=1`. Confirm zero console errors, zero CSP violations, working search/picker/menu/tab/switch interactions, and dark-mode readability.
4. **Live smoke test:** Test in Experience Workspace (`https://da.live/canvas#/<org>/<site>/<path>`) on a **throwaway** site before touching customer demos. Test both insert/drag/navigation and any optional upgraded EW assistant flow.

## Step 6: Register & Ship

Follow [docs/hosting-and-registration.md](../../docs/hosting-and-registration.md) to host via AEM Code Sync or GitHub Pages and register the extension in the site's DA `library` config sheet (`title`, `path`, `icon`, `experience`).

## Pre-Ship Checklist

- [ ] Strict CSP `<meta>` present; importmap SHA-256 hash matches `npm test`
- [ ] `setConfig({ codeBase: CODE_BASE })` runs before shared `nx2` imports
- [ ] All icons (including `chevronleft-10`, `search-20`, `close-20`, `more-20`) bundled locally with `id="icon"`
- [ ] 100% `--s2-*` tokens + `color-scheme: light dark`; readable at 360px rail width
- [ ] `nx-picker` wrapped inside flex rows; `popoverOpen()` guards background `render()`
- [ ] Zero dynamic `innerHTML` with untrusted content; external links use `safeUrl()` + `noopener noreferrer`
- [ ] Secrets stored only in browser `localStorage` (with a Clear action), never in DA config sheets
- [ ] SDK capabilities checked before calling optional actions; no auto-retry on `timeout`
- [ ] `?demo=1` works standalone without DA login or external API keys
- [ ] `npm test` and `npm run lint` pass cleanly, and live smoke test verified on a throwaway site
