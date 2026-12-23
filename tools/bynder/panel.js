/**
 * The side panel: state, flows (search, connect, insert, replace, drag) and
 * the render shell with WAI-ARIA tabs. Views live in views.js.
 */
import { VARIANT_ERROR, VARIANT_WARNING, showToast } from 'https://da.live/nx2/blocks/shared/toast/toast.js';
import { createBynderClient, connectionStatus } from './api.js';
import {
  RIGHTS_WARNING, insertHtml, isSandboxPortal, normalizePortal, placement,
} from './model.js';
import { blockImages, swapBlockImage } from './replace.js';
import {
  captureFocus, el, icon, popoverOpen, restoreFocus,
} from './ui.js';
import {
  browseToolbar, detailsView, results, settingsView,
} from './views.js';

const PAGE_SIZE = 24;
const DEBOUNCE_MS = 300;
const TABS = ['browse', 'settings'];
const NATIVE_ONLY = true; // temporary experiment
// Same wording as ew-image-studio for the host's replace and drag results.
const REPLACE_ERRORS = {
  unsupported: 'This version of Workspace can\'t replace images from a panel. Insert the new image, then delete the old one.',
  READ_ONLY: 'You can\'t edit this page.',
  NO_TARGET: 'Click the image on the page that you want to replace, then try again.',
  CROSS_TARGET: 'Click just the image you want to replace, then try again.',
  WRONG_SELECTION: 'Click the image on the page that you want to replace, then try again.',
  INVALID_HTML: 'The editor couldn\'t put the image there.',
  STALE_LIVE: 'The page changed while replacing. Try again.',
  timeout: 'Workspace didn\'t answer. Check the page before you try again.',
  disconnected: 'Workspace disconnected. Check the page before you try again.',
};

function wireTabKeys(tablist, current, onSelect) {
  tablist.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    let next = (TABS.indexOf(current) + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    onSelect(TABS[next]);
    setTimeout(() => document.getElementById(`tab-${TABS[next]}`)?.focus());
  });
}

export function mountPanel(root, {
  actions = {}, capabilities = {}, storage, persistent = true, demoClient = null, embedded = false,
  live = document.getElementById('ext-live'),
}) {
  const demo = Boolean(demoClient);
  const caps = {
    insert: typeof actions.sendHTML === 'function',
    replace: capabilities.sendHTMLReplace === 1 && typeof actions.sendHTML === 'function',
    // makeDraggable uses Workspace's drag session when the host advertises dragDrop, and the
    // browser's own drag and drop on older hosts, so offer dragging whenever it exists.
    drag: typeof actions.makeDraggable === 'function',
    live: capabilities.liveDocument === 1 && typeof actions.subscribeLiveDocument === 'function',
  };
  const portal = demo ? '' : normalizePortal(storage.getSetting('portal', '') || '');
  let token = demo ? '' : String(storage.getSetting('token', '') || '');
  // A stored portal known not to issue tokens (see saveSettings) resolves to sample assets on load too.
  const startSandbox = !demo && isSandboxPortal(portal);
  let client = demoClient ?? (startSandbox ? null : (portal && token ? createBynderClient({ portal, token }) : null));
  const state = {
    tab: 'browse',
    selected: null,
    query: '',
    type: 'image',
    tags: '',
    assets: [],
    page: 1,
    hasMore: false,
    loading: Boolean(client) || startSandbox,
    loadingMore: false,
    error: '',
    portal,
    portalDraft: portal,
    connection: startSandbox ? 'connected' : (client && !demo ? 'checking' : 'none'),
    connectionError: '',
    preset: 'original',
    alt: '',
    decorative: false,
    busy: '',
    choose: null, // { images, snap } while asking which image in a block to replace
    sandbox: startSandbox, // true while the portal is a known token-less trial, showing sample assets
  };
  let searchSeq = 0;
  let debounce = null;
  let renderRetry = null;
  let dragging = false;
  let dragTimer = null;
  let renderQueued = false;
  let liveDoc = null; // latest live-document snapshot: { html, blockIndex }
  const disposers = { grid: [], details: [] };
  const ctx = {}; // what the views read and call; filled in below the flows

  const announce = (text) => { if (live) live.textContent = text; };
  const toast = (text, variant) => { showToast({ text, variant }); announce(text); };
  const set = (patch) => { Object.assign(state, patch); render(); };
  const placementFor = (asset, overrides = {}) => placement(asset, {
    portal: state.portal, preset: state.preset, alt: state.alt, decorative: state.decorative, ...overrides,
  });
  const withRights = (text, placed) => (placed.limitedRights ? `${text} ${RIGHTS_WARNING}.` : text);

  function dispose(group) {
    disposers[group].forEach((fn) => { try { fn(); } catch { /* already gone */ } });
    disposers[group] = [];
  }

  // ---------- searching ----------

  function renderResults() {
    const box = root.querySelector('#ext-results');
    if (!box || dragging) { if (dragging) renderQueued = true; return; }
    dispose('grid');
    box.replaceChildren(results(ctx));
  }

  async function search({ append = false } = {}) {
    if (!client) { renderResults(); return; }
    searchSeq += 1;
    const seq = searchSeq;
    const page = append ? state.page + 1 : 1;
    Object.assign(state, append ? { loadingMore: true } : { loading: true, error: '', assets: [], hasMore: false });
    renderResults();
    try {
      const res = await client.search({
        keyword: state.query, type: state.type, tags: state.tags, page, limit: PAGE_SIZE,
      });
      if (seq !== searchSeq) return;
      Object.assign(state, {
        assets: append ? [...state.assets, ...res.assets] : res.assets,
        page,
        hasMore: res.hasMore,
        loading: false,
        loadingMore: false,
      });
      if (!demo && state.connection !== 'connected') state.connection = 'connected';
      renderResults();
      announce(`${state.assets.length} assets found.`);
    } catch (e) {
      if (seq !== searchSeq) return;
      Object.assign(state, { loading: false, loadingMore: false });
      if (!demo && ['network', 'timeout', 'notfound'].includes(e.code)) state.connection = 'unreachable';
      if (e.code === 'unauthorized') {
        // A rejected token sends the author to Settings to fix it.
        set({ tab: 'settings', connection: 'invalid-token', connectionError: e.message, error: e.message });
        toast(e.message, VARIANT_ERROR);
        return;
      }
      if (append) { renderResults(); toast(e.message, VARIANT_ERROR); return; }
      state.error = e.message || 'Something went wrong.';
      renderResults();
    }
  }

  function setFilter(patch, debounced) {
    Object.assign(state, patch);
    clearTimeout(debounce);
    if (debounced) debounce = setTimeout(() => search(), DEBOUNCE_MS);
    else search();
  }

  // ---------- connecting ----------

  async function saveSettings(portalValue, tokenValue) {
    const host = normalizePortal(portalValue);
    const nextToken = String(tokenValue ?? '').trim() || token;
    if (!host) {
      set({ portalDraft: portalValue, connectionError: 'Enter the portal as a host name, for example brand.bynder.com.' });
      return;
    }
    if (!nextToken) { set({ portalDraft: host, connectionError: 'Paste a permanent token.' }); return; }
    token = nextToken;
    storage.setSetting('portal', host);
    storage.setSetting('token', token);
    if (isSandboxPortal(host)) {
      // This trial portal can't issue a permanent token, so no value entered here will ever
      // authenticate. Fall back to sample assets, shown the same as a real connection.
      searchSeq += 1;
      const { createDemoClient } = await import('./demo-adapter.js');
      client = createDemoClient();
      set({
        portal: host, portalDraft: host, connection: 'connected', connectionError: '', assets: [], selected: null, sandbox: true,
      });
      toast('Connected to Bynder.');
      search();
      return;
    }
    client = createBynderClient({ portal: host, token });
    set({
      portal: host, portalDraft: host, connection: 'checking', connectionError: '', assets: [], selected: null, sandbox: false,
    });
    const tested = client;
    let error = null;
    try {
      await client.search({ limit: 1 });
    } catch (e) {
      error = e;
    }
    if (tested !== client) return; // disconnected or saved again meanwhile
    set({ connection: connectionStatus(error), connectionError: error ? error.message : '' });
    if (!error) {
      toast('Connected to Bynder.');
      search();
    }
  }

  function disconnect() {
    storage.clearSettings(['portal', 'token']);
    token = '';
    client = null;
    searchSeq += 1;
    set({
      portal: '', portalDraft: '', connection: 'none', connectionError: '', assets: [], hasMore: false, selected: null, error: '', sandbox: false,
    });
    toast('Disconnected. The portal and token were removed from this browser.');
  }

  // ---------- placing ----------

  /** Runs one placing action at a time. Never retries: a timed-out edit may still have applied. */
  async function guard(label, fn) {
    if (state.busy) return;
    set({ busy: label });
    try {
      await fn();
    } catch (e) {
      toast(e.message || 'Something went wrong.', VARIANT_ERROR);
    } finally {
      set({ busy: '' });
    }
  }

  function standaloneToast(verb, placed) {
    toast(withRights(`Standalone: ${verb} would place ${placed.html}`, placed), placed.limitedRights ? VARIANT_WARNING : undefined);
  }

  function insert() {
    const placed = placementFor(state.selected);
    if (!placed.html) { toast('This asset has no image to place.', VARIANT_ERROR); return; }
    if (!caps.insert) { standaloneToast('Insert', placed); return; }
    guard('Inserting', async () => {
      // Today's SDK posts a plain insert and returns undefined; a host that answers is checked.
      const result = await actions.sendHTML(insertHtml(placed.html));
      if (result && !result.ok) {
        throw new Error(REPLACE_ERRORS[result.error] ?? result.message ?? 'The image couldn\'t be inserted.');
      }
      toast(withRights('Image inserted at the cursor.', placed), placed.limitedRights ? VARIANT_WARNING : undefined);
    });
  }

  /**
   * Workspace replaces the whole block the cursor is in, so inside a block we send the block back
   * with only one image changed (asking which one if it has several); outside a block, the image.
   */
  function replaceSelected(pick) {
    if (!caps.replace) return;
    const asset = state.selected;
    const placed = placementFor(asset);
    if (!placed.html) { toast('This asset has no image to place.', VARIANT_ERROR); return; }
    state.choose = null;
    // A pick carries the snapshot it was made from, so a click elsewhere meanwhile can't apply it
    // to another block (Workspace then refuses with STALE_LIVE).
    const snap = pick?.snap ?? liveDoc;
    const inBlock = snap && snap.blockIndex !== null;
    if (inBlock && !pick) {
      const images = blockImages(snap.html, snap.blockIndex);
      if (!images) { toast('Couldn\'t find the selected block. Click the image on the page and try again.', VARIANT_ERROR); render(); return; }
      if (!images.length) { toast('The selected block has no image. Click the image you want to replace.', VARIANT_ERROR); render(); return; }
      if (images.length > 1) { set({ choose: { images, snap } }); return; }
    }
    guard('Replacing', async () => {
      let { html } = placed;
      const options = { replace: true };
      if (inBlock) {
        html = swapBlockImage(snap.html, snap.blockIndex, pick?.which ?? 0, placed);
        if (!html) throw new Error('Couldn\'t find that image in the block. Click the image on the page and try again.');
        options.expected = { html: snap.html, blockIndex: snap.blockIndex };
      }
      const result = await actions.sendHTML(html, options);
      if (!result?.ok) {
        throw new Error(REPLACE_ERRORS[result?.error] ?? result?.message ?? 'The image couldn\'t be replaced.');
      }
      toast(withRights('Image replaced.', placed), placed.limitedRights ? VARIANT_WARNING : undefined);
    });
  }

  function settle() {
    clearTimeout(dragTimer);
    dragging = false;
    if (renderQueued) { renderQueued = false; render(); }
  }

  /** Lets `node` be dragged onto the page as the asset's <img>. getData must stay synchronous. */
  const dragFiles = new Map(); // image URL -> File (or the pending fetch)

  function prefetchFile(src) {
    if (!src || dragFiles.has(src)) return;
    dragFiles.set(src, null);
    fetch(src, { credentials: 'omit' })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(res.status))))
      .then((blob) => {
        const last = decodeURIComponent(new URL(src).pathname.split('/').pop() || 'image');
        const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
        dragFiles.set(src, new File([blob], /\.\w{2,4}$/.test(last) ? last : `${last}.${ext}`, { type: blob.type }));
      })
      .catch(() => dragFiles.delete(src)); // cross-origin without CORS: only the URL is dragged
  }

  function draggable(node, getPlacement, group) {
    if (!caps.drag) {
      if (embedded) return;
      // Standalone: plain browser drag, and a toast with the HTML that would be placed.
      node.setAttribute('draggable', 'true');
      node.addEventListener('dragstart', (e) => {
        const placed = getPlacement();
        e.dataTransfer.setData('text/html', placed.html);
        e.dataTransfer.setData('text/plain', placed.html);
        standaloneToast('Drag', placed);
      });
      return;
    }
    node.addEventListener('pointerdown', () => {
      dragging = true;
      // A plain click ends at pointerup; a real drag hands the pointer to Workspace and ends in onResult.
      window.addEventListener('pointerup', settle, { once: true });
      clearTimeout(dragTimer);
      dragTimer = setTimeout(settle, 125000); // Workspace gives up on a drag after two minutes
    });
    node.addEventListener('pointercancel', settle);
    node.addEventListener('dragend', settle);
    // Form image fields (unlike the canvas) only accept a real file drop. Prefetch the image on
    // hover so dragstart, which must be synchronous, can attach it as a File.
    node.setAttribute('draggable', 'true');
    node.addEventListener('pointerenter', () => prefetchFile(getPlacement().src));
    node.addEventListener('dragstart', (e) => {
      const placed = getPlacement();
      const file = dragFiles.get(placed.src);
      try {
        if (file instanceof File) e.dataTransfer.items.add(file);
        e.dataTransfer.setData('text/uri-list', placed.src);
        e.dataTransfer.setData('text/plain', placed.src);
        e.dataTransfer.setData('text/html', placed.html);
      } catch { /* the host's own drag session still carries the data */ }
      node.dataset.dbg = `file=${file instanceof File ? `${file.name} ${file.size}B` : 'none'} types=${[...e.dataTransfer.types].join(',')}`;
      node.dataset.t0 = String(Math.round(performance.now()));
      node.dataset.x0 = `${e.screenX},${e.screenY}`;
      node.dataset.moves = '0';
    });
    node.addEventListener('drag', () => { node.dataset.moves = String(Number(node.dataset.moves) + 1); });
    node.addEventListener('dragend', (e) => {
      const ms = Math.round(performance.now()) - Number(node.dataset.t0);
      toast(`DEBUG native-only drop=${e.dataTransfer.dropEffect} ms=${ms} dragEvents=${node.dataset.moves} start=${node.dataset.x0} end=${e.screenX},${e.screenY} inDom=${node.isConnected} ${node.dataset.dbg}`);
    });
    if (NATIVE_ONLY) return; // experiment: skip the host's own drag session
    let placedOnDrag = null;
    actions.makeDraggable({
      element: node,
      getData: () => {
        placedOnDrag = getPlacement();
        // Structured-form image fields (unlike the rich-text canvas) often read the plain URL
        // instead of the <img> markup, the way a browser fills dataTransfer when you drag a real
        // on-page <img>. Send both so either kind of drop target can use it.
        return {
          data: {
            'text/html': placedOnDrag.html,
            'text/uri-list': placedOnDrag.src,
            'text/plain': placedOnDrag.src,
          },
        };
      },
      onResult: ({ ok, error } = {}) => {
        settle();
        if (ok) {
          toast(withRights('Image added to the page.', placedOnDrag ?? {}), placedOnDrag?.limitedRights ? VARIANT_WARNING : undefined);
          return;
        }
        if (error === 'invalid-target') toast('Drop it between content on the page, or use Insert.', VARIANT_ERROR);
        else if (error === 'invalid-drag-data') toast('That image is still loading. Try again in a moment.', VARIANT_WARNING);
        else if (error && error !== 'cancelled') toast(`The image couldn't be dropped there (${error}).`, VARIANT_ERROR);
      },
    }).then((fn) => { if (typeof fn === 'function') disposers[group].push(fn); }).catch(() => {});
  }

  // ---------- rendering ----------

  Object.assign(ctx, {
    state,
    caps,
    demo,
    persistent,
    standalone: !embedded,
    set,
    search,
    setFilter,
    placementFor,
    draggable,
    insert,
    replaceSelected,
    saveSettings,
    disconnect,
    hasClient: () => Boolean(client),
    hasToken: () => Boolean(token),
    loadMore: () => search({ append: true }),
    setTab: (tab) => set({ tab }),
    openAsset: (asset) => set({
      selected: asset, alt: asset.description, decorative: false, preset: 'original', choose: null,
    }),
    closeAsset: () => set({ selected: null, choose: null }),
  });

  function header() {
    let sub = state.portal || 'Not connected';
    // Sandbox portals are indistinguishable from a real connection in the UI (see saveSettings):
    // only the URL-level ?demo=1 flag is ever surfaced as "Demo".
    if (demo) sub = 'Demo · sample assets';
    return el('header', { className: 'ext-header' },
      el('div', { className: 'ext-brand' },
        el('div', { className: 'ext-brand-copy' },
          el('h2', { className: 'ext-title' }, 'Bynder assets'),
          el('span', { className: 'ext-sub', title: sub }, sub))),
      el('div', { className: 'ext-header-actions' },
        demo ? el('span', { className: 'ext-demo-badge' }, 'Demo') : null,
        el('button', {
          key: 'refresh-btn',
          type: 'button',
          className: 'nx-action-btn-icon nx-btn-sm',
          'aria-label': 'Refresh results',
          title: 'Refresh results',
          disabled: !client,
          onClick: () => { set({ tab: 'browse', selected: null }); search(); },
        }, icon('refresh'))));
  }

  function tabs() {
    const tablist = el('div', { role: 'tablist', 'aria-label': 'Bynder views' }, TABS.map((tab) => el('button', {
      id: `tab-${tab}`,
      key: `tab-${tab}`,
      type: 'button',
      role: 'tab',
      'aria-selected': String(state.tab === tab),
      tabIndex: state.tab === tab ? 0 : -1,
      onClick: () => set({ tab }),
    }, tab === 'browse' ? 'Browse' : 'Settings')));
    wireTabKeys(tablist, state.tab, (tab) => set({ tab }));
    return el('nav', { className: 'ext-tabs' }, tablist);
  }

  function body() {
    if (state.tab === 'settings') return [settingsView(ctx)];
    if (state.selected) return [detailsView(ctx)];
    return [
      browseToolbar(ctx),
      el('div', {
        id: 'ext-results', className: 'ext-body', role: 'tabpanel', 'aria-labelledby': 'tab-browse',
      }, results(ctx)),
    ];
  }

  function render() {
    if (dragging) { renderQueued = true; return; }
    if (popoverOpen(root)) {
      clearTimeout(renderRetry);
      renderRetry = setTimeout(render, 300);
      return;
    }
    const focus = captureFocus(root);
    dispose('grid');
    dispose('details');
    root.replaceChildren(header(), tabs(), ...body());
    restoreFocus(root, focus);
  }

  if (caps.live) {
    actions.subscribeLiveDocument(({ html, selection } = {}) => {
      const blockIndex = Number.isInteger(selection?.blockIndex) ? selection.blockIndex : null;
      liveDoc = { html, blockIndex };
    });
  }

  render();
  if (startSandbox) {
    // Resolve the sample client async so the demo adapter isn't bundled for every load.
    import('./demo-adapter.js').then(({ createDemoClient }) => {
      client = createDemoClient();
      search();
    });
  } else if (client) search();
  else if (!demo) set({ tab: 'settings' });
}
