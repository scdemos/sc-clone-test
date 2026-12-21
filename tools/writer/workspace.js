/**
 * Experience Workspace side of the panel: capabilities, the voice guide, what text is in
 * scope, and applying edits. Takes the SDK `actions` as an argument, so it runs in Node tests.
 */
import {
  blockHtml, extractBlocks, limitBlocks, metaPrompt, replacePrompt, voiceGuideText, voiceGuideUrl,
} from './model.js';

/** Workspace's sendHTML replace errors, in words an author can act on (as in ew-image-studio). */
export const REPLACE_ERRORS = {
  unsupported: 'This version of Workspace can\'t replace text from a panel.',
  READ_ONLY: 'You can\'t edit this page.',
  NO_TARGET: 'Click in the block on the page, then apply again.',
  CROSS_TARGET: 'Click in just one block on the page, then apply again.',
  WRONG_SELECTION: 'Click in the block on the page, then apply again.',
  INVALID_HTML: 'The editor couldn\'t take this change.',
  STALE_LIVE: 'The page changed while applying. Run the check again.',
  timeout: 'Workspace didn\'t answer. Check the page before you try again.',
  disconnected: 'The connection to Workspace was lost. Check the page before you try again.',
};

export const CHANGED = 'This block changed since it was read. Run the check again.';

export function readCaps(capabilities = {}, actions = {}) {
  return {
    live: capabilities.liveDocument === 1 && typeof actions.subscribeLiveDocument === 'function',
    replace: capabilities.sendHTMLReplace === 1 && typeof actions.sendHTML === 'function',
    selection: typeof actions.getSelection === 'function',
    chat: typeof actions.setPrompt === 'function',
    review: typeof actions.saveDocument === 'function' && typeof actions.openComparison === 'function',
    navigate: typeof actions.setHash === 'function',
  };
}

/**
 * Reads the voice guide page (read only): { status: 'ok' | 'missing' | 'empty' | 'error', path, text?, message? }.
 */
export async function loadVoiceGuide({ daFetch, page, path }) {
  if (!page?.org || !page?.site || typeof daFetch !== 'function') {
    return { status: 'error', path, message: 'Open the panel in Experience Workspace to read the voice guide.' };
  }
  let resp;
  try {
    resp = await daFetch(voiceGuideUrl(page, path));
  } catch {
    return { status: 'error', path, message: 'Couldn\'t read the voice guide.' };
  }
  if (resp.status === 404) return { status: 'missing', path };
  if (!resp.ok) return { status: 'error', path, message: `Couldn't read the voice guide (${resp.status}).` };
  const text = voiceGuideText(await resp.text());
  return text ? { status: 'ok', path, text } : { status: 'empty', path };
}

function scoped(snapshot, blocks) {
  if (!blocks.length) throw new Error('There\'s no text here to work on.');
  return { snapshot, ...limitBlocks(blocks) };
}

/**
 * The text blocks to send: the current block or the whole page from the live document, or the
 * author's selection on hosts without live document support. Throws with a message for the author.
 */
export async function readScope({ scope, caps, actions, liveDoc }) {
  if (caps.live) {
    if (!liveDoc) throw new Error('The page is still loading. Try again in a moment.');
    const blockIndex = scope === 'page' ? null : liveDoc.blockIndex;
    if (scope !== 'page' && blockIndex === null) throw new Error('Click in a block on the page, or switch to Page.');
    return scoped(liveDoc, extractBlocks(liveDoc.html, { blockIndex }).blocks);
  }
  if (!caps.selection) throw new Error('This version of Workspace doesn\'t share the page with panels.');
  let html;
  try {
    html = await actions.getSelection();
  } catch {
    throw new Error('Select the text you want to work on in the page, then try again.');
  }
  return scoped(null, extractBlocks(html).blocks);
}

/**
 * Applies text changes: [{ position, segment, before, after, pair? }].
 * - Replace: when the host supports sendHTML replace and every change is in the block the cursor
 *   is in, rebuild that block with the new text and send it with the `expected` guard.
 * - Otherwise: prefill the Workspace assistant with `Replace "…" with "…"` for the author to send.
 * Refuses when the text changed since it was read. Never retries: a timed-out edit may have landed.
 */
export async function applyChanges({ changes, liveDoc, caps, actions }) {
  if (liveDoc) {
    const now = extractBlocks(liveDoc.html).blocks;
    const stale = changes.some((c) => now[c.position]?.text !== c.before);
    if (stale) return { ok: false, code: 'changed', message: CHANGED };
  }
  const segment = changes[0]?.segment ?? null;
  const oneBlock = changes.every((c) => c.segment === segment);
  if (caps.replace && liveDoc && oneBlock && segment !== null && liveDoc.blockIndex === segment) {
    let html;
    try {
      html = blockHtml(liveDoc.html, segment, changes);
    } catch {
      return { ok: false, code: 'changed', message: CHANGED };
    }
    let result;
    try {
      result = await actions.sendHTML(html, {
        replace: true,
        expected: { html: liveDoc.html, blockIndex: liveDoc.blockIndex },
      });
    } catch (e) {
      result = { ok: false, error: typeof e === 'string' ? e : e?.message };
    }
    if (!result?.ok) {
      return {
        ok: false,
        code: result?.error ?? 'failed',
        message: REPLACE_ERRORS[result?.error] ?? result?.message ?? 'The change couldn\'t be applied.',
      };
    }
    return { ok: true, method: 'replace', html };
  }
  if (caps.chat) {
    actions.setPrompt(replacePrompt(changes.map((c) => c.pair ?? c)), { autoSend: false });
    return { ok: true, method: 'assistant' };
  }
  return { ok: false, code: 'unsupported', message: 'This version of Workspace can\'t take edits from a panel. Copy the text instead.' };
}

/** A meta description has no text on the page to replace: the assistant sets it, after the author confirms. */
export function applyMeta({ text, caps, actions }) {
  if (!caps.chat) return { ok: false, code: 'unsupported', message: 'Copy the description into the page metadata.' };
  actions.setPrompt(metaPrompt(text), { autoSend: false });
  return { ok: true, method: 'assistant' };
}

/** Saves pending edits, then opens Workspace's comparison of the document against the live page. */
export async function reviewChanges(actions) {
  const saved = await actions.saveDocument();
  if (saved && saved.ok === false) throw new Error(saved.error ? `Couldn't save the page: ${saved.error}` : 'Couldn\'t save the page.');
  actions.openComparison({ candidate: 'document', baseline: 'live' });
}
