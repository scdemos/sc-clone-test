/**
 * History tab: changes applied in this browser session, newest first, with Copy as note.
 */
import { truncate } from './model.js';
import { el, icon } from './ui.js';

const METHOD_LABEL = { replace: 'Replaced in the editor', assistant: 'Sent to the assistant' };

const clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function entryRow(entry) {
  return el('li', { className: 'ew-entry' },
    el('div', { className: 'ew-entry-head' },
      el('span', { className: 'ew-entry-title' }, entry.source),
      el('span', { className: 'ew-fine' }, clock(entry.at))),
    el('span', { className: 'ew-fine ew-ellipsis', title: entry.path }, `${entry.path} \u00b7 ${entry.model}`),
    el('p', {}, el('span', { className: 'ew-label' }, 'Before'), truncate(entry.before, 140)),
    el('p', {}, el('span', { className: 'ew-label' }, 'After'), truncate(entry.after, 140)),
    el('span', { className: 'ew-fine' }, METHOD_LABEL[entry.method] ?? entry.method));
}

export function historyView(ctx) {
  const { history } = ctx.state;
  if (!history.length) {
    return el('div', { className: 'ew-stack' },
      el('p', { className: 'ew-empty' }, 'Changes you apply show up here. The list stays in this browser tab and is never sent anywhere.'));
  }
  return el('div', { className: 'ew-stack' },
    el('div', { className: 'ew-actions' },
      el('button', {
        key: 'copy-note', type: 'button', className: 'nx-btn-primary nx-btn-sm', onClick: ctx.copyHistory,
      }, 'Copy as note'),
      el('button', {
        key: 'clear-history', type: 'button', className: 'nx-action-btn-quiet nx-btn-sm', onClick: ctx.clearHistory,
      }, icon('delete'), 'Clear')),
    el('p', { className: 'ew-fine' }, `${history.length} change${history.length === 1 ? '' : 's'} this session, kept only in this browser tab.`),
    el('ul', { className: 'ew-history' }, [...history].reverse().map(entryRow)));
}
