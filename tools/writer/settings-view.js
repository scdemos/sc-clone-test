/**
 * Settings: the author's WRITER API key (browser localStorage only, with Disconnect) and the
 * path of the voice guide page on this site.
 */
import { MODEL } from './api.js';
import { el, external, spinner, statusLight } from './ui.js';

const KEY_HELP = 'https://dev.writer.com/api-reference/api-keys';

const CONNECTION = {
  connected: ['live', 'Connected'],
  invalid: ['error', 'Invalid key'],
  unreachable: ['warn', 'Unreachable'],
  checking: ['off', 'Checking\u2026'],
  saved: ['off', 'Key saved, not checked yet'],
  none: ['off', 'Not connected'],
  demo: ['live', 'Demo: sample answers'],
};

function connectionLight(ctx) {
  const { state } = ctx;
  let status = state.connection;
  if (status === 'unknown' && ctx.demo) status = 'demo';
  else if (status === 'unknown') status = state.key ? 'saved' : 'none';
  const [variant, label] = CONNECTION[status] ?? CONNECTION.none;
  return statusLight(variant, label);
}

function keyCard(ctx) {
  const { state } = ctx;
  const input = el('input', {
    id: 'ew-key',
    key: 'api-key',
    type: 'password',
    autocomplete: 'off',
    spellcheck: 'false',
    className: 'nx-input',
    placeholder: state.key ? 'Saved: paste a new key to replace it' : 'Paste your WRITER API key',
    'aria-describedby': 'ew-key-notice',
  });
  const connecting = state.busy === 'Connecting';
  return el('section', { className: 'ew-card' },
    el('div', { className: 'ew-card-head' }, el('h3', {}, 'WRITER API key'), connectionLight(ctx)),
    ctx.demo && el('p', { className: 'ew-note is-info' }, 'Demo mode uses sample answers: no key is needed and nothing is sent.'),
    el('form', {
      className: 'ew-row',
      onSubmit: (e) => {
        e.preventDefault();
        ctx.saveKey(input.value);
      },
    },
    input,
    el('button', {
      key: 'save-key', type: 'submit', className: 'nx-btn-accent nx-btn-sm', disabled: Boolean(state.busy),
    }, connecting ? spinner() : null, connecting ? 'Checking' : 'Save')),
    el('p', { id: 'ew-key-notice', className: 'ew-note is-info' }, 'Text you check or rewrite is sent to WRITER.'),
    el('p', { className: 'ew-fine' }, ctx.persistent
      ? 'The key stays in this browser and is only sent to api.writer.com. '
      : 'This browser blocks storage for the panel, so the key is kept only until you close it. ',
    external(KEY_HELP, 'How to create a key')),
    state.key && el('button', {
      key: 'disconnect', type: 'button', className: 'nx-action-btn nx-btn-sm ew-start', onClick: ctx.disconnect,
    }, 'Disconnect'));
}

function voiceCard(ctx) {
  const { state } = ctx;
  const input = el('input', {
    id: 'ew-voice-path',
    key: 'voice-path',
    type: 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    className: 'nx-input',
    value: state.voicePath,
    'aria-label': 'Voice guide page path',
  });
  return el('section', { className: 'ew-card' },
    el('h3', {}, 'Voice guide page'),
    el('p', { className: 'ew-fine' }, 'A page on this site that the brand team edits like any other. The panel only reads it.'),
    el('form', {
      className: 'ew-row',
      onSubmit: (e) => {
        e.preventDefault();
        ctx.saveVoicePath(input.value);
      },
    },
    input,
    el('button', {
      key: 'save-voice', type: 'submit', className: 'nx-btn-accent nx-btn-sm', disabled: Boolean(state.busy),
    }, 'Save')));
}

export function settingsView(ctx) {
  return el('div', { className: 'ew-stack' },
    keyCard(ctx),
    voiceCard(ctx),
    el('section', { className: 'ew-card' },
      el('h3', {}, 'Model'),
      el('p', { className: 'ew-fine' }, `${MODEL}, through the WRITER API. WRITER suggests; you decide. This panel never previews or publishes.`)));
}
