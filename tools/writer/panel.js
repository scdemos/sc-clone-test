/**
 * WRITER brand voice panel: Check, Rewrite and History tabs plus Settings. Holds the state,
 * the live document snapshot and the render guard; the views live in *-view.js.
 * WRITER suggests and the author decides: nothing here previews or publishes.
 */
import { showToast } from 'https://da.live/nx2/blocks/shared/toast/toast.js';
import { MODEL } from './api.js';
import { checkView } from './check-view.js';
import { historyView } from './history-view.js';
import {
  DEFAULT_VOICE_PATH, GENERIC_VOICE, applyQuote, formatHistoryNote, normalizeVoicePath, presetById,
} from './model.js';
import { rewriteView } from './rewrite-view.js';
import { scopeView } from './scope-view.js';
import { settingsView } from './settings-view.js';
import {
  captureFocus, copyText, el, icon, menu, popoverOpen, restoreFocus,
} from './ui.js';
import {
  CHANGED, applyChanges, applyMeta, loadVoiceGuide, readCaps, readScope, reviewChanges,
} from './workspace.js';

const TABS = [{ id: 'check', label: 'Check' }, { id: 'rewrite', label: 'Rewrite' }, { id: 'history', label: 'History' }];
const HISTORY_LIMIT = 50;

export function mountPanel(root, {
  workspace, storage, persistent, history, writerFactory, live = document.getElementById('ew-live'),
}) {
  const { page, actions, demo } = workspace;
  const caps = readCaps(workspace.capabilities, actions);
  const state = {
    tab: 'check',
    view: 'main',
    scope: 'block',
    busy: '',
    message: null, // { level, text }
    applied: '', // 'replace' | 'assistant' after an edit, for Review changes
    key: String(storage.getSetting('apiKey', '') || ''),
    connection: 'unknown',
    voicePath: normalizeVoicePath(storage.getSetting('voicePath', '')) || DEFAULT_VOICE_PATH,
    voice: { status: 'loading' },
    blockIndex: null,
    check: null,
    preset: 'voice',
    instruction: '',
    rewrite: null,
    history: history.load(),
  };
  let writer = null;
  if (demo) writer = writerFactory();
  else if (state.key) writer = writerFactory(state.key);
  let liveDoc = null; // latest live-document snapshot: { html, blockIndex }
  let voiceLoad = null;
  let voiceSeq = 0;
  let retryTimer = null;

  const set = (patch) => { Object.assign(state, patch); render(); };
  const flash = (level, text) => {
    set({ message: { level, text } });
    if (live) live.textContent = text;
    if (level !== 'error') setTimeout(() => { if (state.message?.text === text) set({ message: null }); }, 6000);
  };

  /** Runs one action at a time with a busy state and readable errors. */
  async function guard(label, fn) {
    if (state.busy) return;
    set({ busy: label, message: null });
    try {
      await fn();
    } catch (e) {
      if (e.code === 'unauthorized') state.connection = 'invalid';
      else if (e.code === 'network') state.connection = 'unreachable';
      flash('error', e.message || 'Something went wrong.');
    } finally {
      set({ busy: '' });
    }
  }

  // ---------- voice guide ----------

  function loadVoice() {
    voiceSeq += 1;
    const seq = voiceSeq;
    state.voice = { status: 'loading', path: state.voicePath };
    voiceLoad = loadVoiceGuide({ daFetch: actions.daFetch, page, path: state.voicePath }).then((voice) => {
      if (seq === voiceSeq) set({ voice }); // a newer path may have been saved meanwhile
      return voice;
    });
    return voiceLoad;
  }

  async function currentVoice() {
    if (state.voice.status === 'loading') await voiceLoad;
    const { voice } = state;
    return voice.status === 'ok' ? { text: voice.text } : { text: GENERIC_VOICE, generic: true };
  }

  // ---------- WRITER calls ----------

  function needWriter() {
    if (writer) return true;
    set({ view: 'settings' });
    flash('info', 'Add your WRITER API key to check and rewrite copy.');
    return false;
  }

  const succeeded = () => { if (!demo) state.connection = 'connected'; };

  function runCheck() {
    if (!needWriter()) return;
    guard('Checking', async () => {
      const scope = await readScope({ scope: state.scope, caps, actions, liveDoc });
      const result = await writer.check({ voice: await currentVoice(), blocks: scope.blocks });
      succeeded();
      if (!result.ok) throw new Error('WRITER\'s answer couldn\'t be read. Try again.');
      const issues = result.issues.map((issue, id) => ({ ...issue, id, state: 'open' }));
      set({ check: { ...scope, issues, dropped: result.dropped }, applied: '' });
    });
  }

  function runRewrite() {
    if (!needWriter()) return;
    const { preset, instruction } = state;
    guard('Rewriting', async () => {
      const scope = await readScope({ scope: state.scope, caps, actions, liveDoc });
      const result = await writer.rewrite({
        voice: await currentVoice(), blocks: scope.blocks, preset, instruction,
      });
      succeeded();
      if (!result.ok) throw new Error('WRITER\'s answer couldn\'t be read. Try again.');
      set({ rewrite: { ...scope, ...result, preset, applied: false }, applied: '' });
    });
  }

  // ---------- applying ----------

  function record(pairs, source, method) {
    const entries = pairs.map(({ before, after }) => ({
      at: Date.now(), path: page.path || '/', source, before, after, model: writer?.model ?? MODEL, method,
    }));
    state.history = [...state.history, ...entries].slice(-HISTORY_LIMIT);
    history.save(state.history);
  }

  function apply(changes, source, onDone) {
    guard('Applying', async () => {
      const out = await applyChanges({ changes, liveDoc, caps, actions });
      if (!out.ok) throw new Error(out.message);
      record(changes.map((c) => c.pair ?? c), source, out.method);
      onDone(out.method);
      state.applied = out.method;
      flash('success', out.method === 'replace'
        ? 'Change applied. Review it before you publish.'
        : 'The change is in the assistant. Review it there and press send.');
    });
  }

  function applyIssue(issue) {
    const { check } = state;
    const block = check.blocks[issue.blockIndex];
    const after = applyQuote(block.text, issue.quote, issue.suggestion);
    if (after === null) { flash('error', CHANGED); return; }
    const change = {
      position: block.position,
      segment: block.segment,
      before: block.text,
      after,
      pair: { before: issue.quote, after: issue.suggestion },
    };
    apply([change], 'Check', (method) => {
      const blocks = method === 'replace'
        ? check.blocks.map((b) => (b.index === block.index ? { ...b, text: after } : b))
        : check.blocks;
      const issues = check.issues.map((i) => (i.id === issue.id ? { ...i, state: 'applied' } : i));
      state.check = { ...check, blocks, issues };
    });
  }

  function dismissIssue(issue) {
    const issues = state.check.issues.map((i) => (i.id === issue.id ? { ...i, state: 'dismissed' } : i));
    set({ check: { ...state.check, issues } });
  }

  function applyRewrite() {
    const result = state.rewrite;
    const { label } = presetById(result.preset);
    if (result.text) {
      const out = applyMeta({ text: result.text, caps, actions });
      if (!out.ok) { flash('error', out.message); return; }
      record([{ before: '(page meta description)', after: result.text }], label, out.method);
      state.applied = out.method;
      set({ rewrite: { ...result, applied: true } });
      flash('success', 'The description is in the assistant. Review it there and press send.');
      return;
    }
    const changes = result.changes.map((c) => {
      const block = result.blocks[c.blockIndex];
      return { position: block.position, segment: block.segment, before: c.before, after: c.after };
    });
    apply(changes, label, () => { state.rewrite = { ...result, applied: true }; });
  }

  async function copy(text, done) {
    if (await copyText(text)) showToast({ text: done });
    else flash('error', 'Couldn\'t copy. Select the text and copy it instead.');
  }

  // ---------- settings ----------

  async function saveKey(value) {
    const key = value.trim();
    if (!key) { flash('error', 'Paste your WRITER API key first.'); return; }
    const client = demo ? writerFactory() : writerFactory(key);
    set({ busy: 'Connecting', connection: 'checking', message: null });
    let level = 'success';
    let text = 'Connected to WRITER.';
    try {
      await client.ping();
      state.connection = 'connected';
    } catch (e) {
      state.connection = { unauthorized: 'invalid', rate: 'connected' }[e.code] ?? 'unreachable';
      level = e.code === 'rate' ? 'warn' : 'error';
      text = e.message;
    }
    if (state.connection !== 'invalid') {
      storage.setSetting('apiKey', key);
      state.key = key;
      writer = client;
    }
    state.busy = '';
    flash(level, text);
  }

  function disconnect() {
    storage.setSetting('apiKey', null);
    writer = demo ? writerFactory() : null;
    set({ key: '', connection: 'unknown' });
    showToast({ text: 'Disconnected. The key was removed from this browser.' });
  }

  function saveVoicePath(value) {
    const path = normalizeVoicePath(value);
    if (!path) { flash('error', 'Use a page path on this site, like /brand/voice-guide.'); return; }
    storage.setSetting('voicePath', path === DEFAULT_VOICE_PATH ? null : path);
    state.voicePath = path;
    loadVoice();
    flash('success', `Voice guide set to ${path}.`);
  }

  // ---------- live document ----------

  if (caps.live) {
    actions.subscribeLiveDocument(({ html, selection }) => {
      const blockIndex = Number.isInteger(selection?.blockIndex) ? selection.blockIndex : null;
      liveDoc = { html, blockIndex };
      if (blockIndex !== state.blockIndex) set({ blockIndex });
    });
  }

  // ---------- views ----------

  const ctx = {
    state,
    caps,
    demo,
    persistent,
    get ready() { return Boolean(writer); },
    runCheck,
    runRewrite,
    applyIssue,
    dismissIssue,
    applyRewrite,
    copyRewrite: () => copy(state.rewrite.text || state.rewrite.changes.map((c) => c.after).join('\n\n'), 'Copied the rewrite.'),
    copyHistory: () => copy(formatHistoryNote(state.history), 'Copied the history as a note.'),
    clearHistory: () => { history.clear(); set({ history: [] }); },
    setScope: (scope) => set({ scope }),
    selectDemoBlock: (index) => workspace.select(index),
    createVoiceGuide: () => actions.setHash(`/${page.org}/${page.site}${state.voice.path}`),
    setPreset: (preset) => set({ preset }),
    setInstruction: (instruction) => { state.instruction = instruction; },
    saveKey,
    disconnect,
    saveVoicePath,
  };

  function header() {
    const where = demo ? 'Demo \u00b7 sample resort page' : `${page.org}/${page.site}${page.path}`;
    return el('header', { className: 'ew-header' },
      el('div', { className: 'ew-brand' },
        el('h2', { className: 'ew-title' }, 'WRITER brand voice'),
        el('span', { className: 'ew-sub', title: where }, where)),
      el('div', { className: 'ew-header-actions' },
        demo && el('span', { className: 'ew-demo-badge' }, 'Demo'),
        menu({
          key: 'more',
          label: 'More actions',
          items: [
            { id: 'settings', label: 'Settings' },
            { id: 'voice', label: 'Reload voice guide', icon: 'refresh' },
          ],
          onSelect: (id) => {
            if (id === 'settings') set({ view: 'settings', message: null });
            else { loadVoice(); render(); }
          },
        })));
  }

  function tabs() {
    const select = (tab) => {
      set({ tab, message: null });
      root.querySelector(`[data-key="tab-${tab}"]`)?.focus();
    };
    const list = el('div', { role: 'tablist', 'aria-label': 'WRITER views' }, TABS.map((t) => el('button', {
      id: `tab-${t.id}`,
      key: `tab-${t.id}`,
      type: 'button',
      role: 'tab',
      'aria-selected': String(state.tab === t.id),
      'aria-controls': 'ew-tabpanel',
      tabIndex: state.tab === t.id ? 0 : -1,
      onClick: () => select(t.id),
    }, t.label)));
    list.addEventListener('keydown', (e) => {
      const ids = TABS.map((t) => t.id);
      const moves = {
        ArrowRight: (ids.indexOf(state.tab) + 1) % ids.length,
        ArrowLeft: (ids.indexOf(state.tab) - 1 + ids.length) % ids.length,
        Home: 0,
        End: ids.length - 1,
      };
      if (!(e.key in moves)) return;
      e.preventDefault();
      select(ids[moves[e.key]]);
    });
    return el('nav', { className: 'ew-tabs' }, list);
  }

  function notices() {
    const { message } = state;
    const review = state.applied && caps.review && el('button', {
      key: 'review',
      type: 'button',
      className: 'nx-btn-outline nx-btn-sm',
      disabled: Boolean(state.busy),
      onClick: () => guard('Saving', () => reviewChanges(actions)),
    }, icon('openin'), 'Review changes');
    if (!message && !review) return null;
    return el('div', { className: 'ew-notices' },
      message && el('p', {
        className: `ew-note is-${message.level}`, role: message.level === 'error' ? 'alert' : 'status',
      }, message.text),
      review);
  }

  function body() {
    if (state.view === 'settings') {
      return el('div', { className: 'ew-body' },
        el('button', {
          key: 'back', type: 'button', className: 'nx-action-btn-quiet nx-btn-sm ew-start ew-back', onClick: () => set({ view: 'main', message: null }),
        }, icon('chevronleft', 10), 'Back'),
        notices(),
        settingsView(ctx));
    }
    const views = { check: checkView, rewrite: rewriteView, history: historyView };
    const needsKey = !writer && state.tab !== 'history';
    return el('div', {
      id: 'ew-tabpanel', className: 'ew-body', role: 'tabpanel', 'aria-labelledby': `tab-${state.tab}`,
    },
    notices(),
    needsKey ? el('section', { className: 'ew-card' },
      el('h3', {}, 'Connect WRITER'),
      el('p', { className: 'ew-fine' }, 'Check and rewrite this page\'s copy against your brand voice with your WRITER API key.'),
      el('button', {
        key: 'open-settings', type: 'button', className: 'nx-btn-accent nx-btn-sm ew-start', onClick: () => set({ view: 'settings' }),
      }, 'Add API key')) : views[state.tab](ctx));
  }

  function render() {
    if (popoverOpen(root)) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(render, 300);
      return;
    }
    const focus = captureFocus(root);
    const main = state.view === 'main';
    root.replaceChildren(...[
      header(),
      main && tabs(),
      main && state.tab !== 'history' && scopeView(ctx),
      body(),
    ].filter(Boolean));
    restoreFocus(root, focus);
  }

  loadVoice();
  render();
}
