/**
 * Rewrite tab: a preset plus an optional instruction, then a before/after view with a
 * word-level diff. Model output is untrusted: everything goes into text nodes via el().
 */
import {
  KIND_LABELS, PRESETS, countWords, presetById, wordDiff,
} from './model.js';
import {
  el, icon, picker, spinner,
} from './ui.js';

function diffView(before, after) {
  return el('p', { className: 'ew-diff' }, wordDiff(before, after).map((part) => {
    if (part.type === 'del') return el('del', {}, part.text);
    if (part.type === 'ins') return el('ins', {}, part.text);
    return part.text;
  }));
}

function changeCard(change, block) {
  return el('li', { className: 'ew-change' },
    el('span', { className: 'ew-fine' }, KIND_LABELS[block?.kind] ?? 'Text'),
    diffView(change.before, change.after),
    el('details', { className: 'ew-plain' },
      el('summary', {}, 'Before and after'),
      el('p', {}, el('span', { className: 'ew-label' }, 'Before'), change.before),
      el('p', {}, el('span', { className: 'ew-label' }, 'After'), change.after)));
}

function resultView(result, ctx) {
  const busy = Boolean(ctx.state.busy);
  const preset = presetById(result.preset);
  const empty = !result.text && !result.changes.length;
  const body = [];
  if (result.text) {
    body.push(el('div', { className: 'ew-change' },
      el('span', { className: 'ew-fine' }, `Meta description \u00b7 ${result.text.length}/${preset.maxChars} characters`),
      el('p', { className: 'ew-diff' }, result.text)));
  } else if (empty) {
    body.push(el('p', { className: 'ew-fine' }, result.note || 'WRITER suggested no changes for this text.'));
  } else {
    body.push(el('ul', { className: 'ew-changes' }, result.changes.map((c) => changeCard(c, result.blocks[c.blockIndex]))));
    if (preset.maxWords) {
      const words = countWords(result.changes.map((c) => c.after).join(' '));
      body.push(el('p', { className: 'ew-fine' }, `Changed text: ${words} word${words === 1 ? '' : 's'}`));
    }
  }
  return el('section', { className: 'ew-result', 'aria-label': 'Rewrite result' },
    el('h3', {}, preset.label),
    ...body,
    result.warning && el('p', { className: 'ew-note is-warn' }, result.warning),
    result.truncated && el('p', { className: 'ew-fine' }, 'This page is long: only its first part was rewritten.'),
    el('div', { className: 'ew-actions' },
      !empty && el('button', {
        key: 'apply-rewrite',
        type: 'button',
        className: 'nx-btn-primary nx-btn-sm',
        disabled: busy || result.applied,
        onClick: ctx.applyRewrite,
      }, result.applied ? 'Applied' : 'Apply'),
      el('button', {
        key: 'retry-rewrite', type: 'button', className: 'nx-action-btn nx-btn-sm', disabled: busy, onClick: ctx.runRewrite,
      }, icon('refresh'), 'Try again'),
      !empty && el('button', {
        key: 'copy-rewrite', type: 'button', className: 'nx-action-btn-quiet nx-btn-sm', onClick: ctx.copyRewrite,
      }, 'Copy')));
}

export function rewriteView(ctx) {
  const { state } = ctx;
  const rewriting = state.busy === 'Rewriting';
  const instruction = el('textarea', {
    id: 'ew-instruction',
    key: 'instruction',
    className: 'nx-input ew-textarea',
    rows: '2',
    maxlength: '500',
    placeholder: 'Optional, for example: mention the free parking',
    onInput: (e) => ctx.setInstruction(e.target.value),
  });
  instruction.value = state.instruction;
  return el('div', { className: 'ew-stack' },
    el('div', { className: 'ew-field' },
      el('span', { className: 'ew-label' }, 'Preset'),
      picker({
        key: 'preset', label: 'Rewrite preset', items: PRESETS.map(({ value, label }) => ({ value, label })), value: state.preset, onChange: ctx.setPreset,
      })),
    el('div', { className: 'ew-field' },
      el('label', { for: 'ew-instruction', className: 'ew-label' }, 'Instruction'),
      instruction),
    el('button', {
      key: 'run-rewrite',
      type: 'button',
      className: 'nx-btn-accent ew-run',
      disabled: Boolean(state.busy) || !ctx.ready,
      onClick: ctx.runRewrite,
    }, rewriting ? spinner() : icon('aigenerate'), rewriting ? 'Rewriting\u2026' : 'Rewrite'),
    state.rewrite && resultView(state.rewrite, ctx));
}
