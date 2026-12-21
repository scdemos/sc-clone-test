/**
 * Check tab: check the scoped text against the voice guide and act on each issue.
 * Model output is untrusted: everything goes into text nodes via el().
 */
import { KIND_LABELS, summarizeIssues } from './model.js';
import {
  el, icon, spinner, statusLight,
} from './ui.js';

const SEVERITY_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };

function issueRow(issue, block, ctx) {
  const busy = Boolean(ctx.state.busy);
  return el('li', { className: 'ew-issue' },
    el('div', { className: 'ew-issue-head' },
      statusLight(issue.severity, SEVERITY_LABEL[issue.severity]),
      block && el('span', { className: 'ew-fine' }, KIND_LABELS[block.kind] ?? 'Text')),
    el('blockquote', { className: 'ew-quote' }, issue.quote),
    el('p', { className: 'ew-issue-text' }, issue.issue),
    issue.suggestion && el('p', { className: 'ew-suggestion' },
      el('span', { className: 'ew-label' }, 'Suggestion'), issue.suggestion),
    el('div', { className: 'ew-actions' },
      el('button', {
        key: `apply-${issue.id}`,
        type: 'button',
        className: 'nx-btn-primary nx-btn-sm',
        disabled: busy || !issue.suggestion,
        onClick: () => ctx.applyIssue(issue),
      }, 'Apply suggestion'),
      el('button', {
        key: `dismiss-${issue.id}`,
        type: 'button',
        className: 'nx-action-btn-quiet nx-btn-sm',
        disabled: busy,
        onClick: () => ctx.dismissIssue(issue),
      }, 'Dismiss')));
}

function summary(result, open) {
  if (result.issues.length && !open.length) return 'All issues handled';
  const applied = result.issues.filter((i) => i.state === 'applied').length;
  return `${summarizeIssues(open)}${applied ? ` \u00b7 ${applied} applied` : ''}`;
}

export function checkView(ctx) {
  const { state } = ctx;
  const result = state.check;
  const open = result ? result.issues.filter((i) => i.state === 'open') : [];
  const checking = state.busy === 'Checking';
  return el('div', { className: 'ew-stack' },
    el('button', {
      key: 'run-check',
      type: 'button',
      className: 'nx-btn-accent ew-run',
      disabled: Boolean(state.busy) || !ctx.ready,
      onClick: ctx.runCheck,
    }, checking ? spinner() : icon('aigenerate'), checking ? 'Checking\u2026' : 'Check against voice'),
    result && el('p', { className: 'ew-summary' },
      open.length ? icon('alertdiamond') : icon('checkmarkcircle'), summary(result, open)),
    result?.truncated && el('p', { className: 'ew-fine' }, 'This page is long: only its first part was checked.'),
    result?.dropped > 0 && el('p', { className: 'ew-fine' },
      `${result.dropped} suggestion${result.dropped === 1 ? '' : 's'} left out because ${result.dropped === 1 ? 'it' : 'they'} didn't match the text that was sent.`),
    open.length > 0 && el('ul', { className: 'ew-issues' },
      open.map((issue) => issueRow(issue, result.blocks[issue.blockIndex], ctx))));
}
