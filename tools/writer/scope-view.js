/**
 * Scope and voice toolbar above Check and Rewrite: Block or Page, and which voice guide is used.
 */
import { DEMO_BLOCKS } from './demo-adapter.js';
import {
  el, picker, segmented, statusLight,
} from './ui.js';

const SCOPES = [{ value: 'block', label: 'Block' }, { value: 'page', label: 'Page' }];

function voiceLine(ctx) {
  const { voice } = ctx.state;
  if (voice.status === 'loading') return statusLight('off', 'Reading the voice guide\u2026');
  if (voice.status === 'ok') return statusLight('live', `Voice guide: ${voice.path}`);
  return el('div', { className: 'ew-voice-missing' },
    statusLight('warn', voice.status === 'error' ? voice.message : `No voice guide found at ${voice.path}`),
    voice.status === 'missing' && ctx.caps.navigate && el('button', {
      key: 'create-voice', type: 'button', className: 'ew-link', onClick: ctx.createVoiceGuide,
    }, 'Create it'),
    el('span', { className: 'ew-fine' }, 'Using a generic "clear, warm, concise" voice instead.'));
}

export function scopeView(ctx) {
  const { state, caps } = ctx;
  let where = 'Uses the text you select on the page.';
  if (caps.live && state.scope === 'page') where = 'The whole page';
  else if (caps.live) where = state.blockIndex === null ? 'Click in a block on the page.' : 'The block your cursor is in';
  return el('div', { className: 'ew-toolbar' },
    el('div', { className: 'ew-row' },
      caps.live && segmented({
        key: 'scope', label: 'What to send', items: SCOPES, value: state.scope, onChange: ctx.setScope,
      }),
      el('span', { className: 'ew-fine ew-grow' }, where)),
    ctx.demo && caps.live && state.scope === 'block' && el('div', { className: 'ew-row' },
      el('span', { className: 'ew-fine' }, 'Demo cursor in'),
      picker({
        key: 'demo-block',
        label: 'Demo: block the cursor is in',
        items: DEMO_BLOCKS,
        value: String(state.blockIndex ?? ''),
        onChange: (value) => ctx.selectDemoBlock(Number(value)),
      })),
    voiceLine(ctx));
}
