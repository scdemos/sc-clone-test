/**
 * XSS-safe DOM builders and wrappers for nx2 Spectrum 2 shared Web Components.
 * Dynamic strings go through text nodes only; URLs pass through safeUrl().
 */
import { safeUrl } from './model.js';

export const CODE_BASE = new URL('.', import.meta.url).href.replace(/\/$/, '');
const ICON_NAME = /^[a-z0-9-]+$/;

/** Renders a bundled S2 SVG icon (./img/icons/s2-icon-{name}-{size}-n.svg#icon). */
export function icon(name, size = 20) {
  if (!ICON_NAME.test(name)) throw new Error(`Unknown icon ${name}`);
  const span = document.createElement('span');
  span.className = 'ext-icon';
  span.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `${CODE_BASE}/img/icons/s2-icon-${name}-${size}-n.svg#icon`);
  svg.append(use);
  span.append(svg);
  return span;
}

/** Safe hyperscript helper. Text passes as text nodes; href validates http(s). */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (v === undefined || v === null || v === false) return;
    if (k === 'className') node.className = v;
    else if (k === 'key') node.dataset.key = v;
    else if (k === 'href') node.setAttribute('href', safeUrl(v) || '#');
    else if (k === 'value') node.value = v;
    else if (k === 'props') Object.assign(node, v);
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? '' : v);
  });
  children.flat().forEach((c) => {
    if (c === null || c === undefined || c === false) return;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  });
  return node;
}

export function spinner() {
  return el('span', { className: 'nx-loading-spinner', 'aria-hidden': 'true' });
}

/** Copies text to the clipboard, falling back to a hidden textarea where the Clipboard API is blocked. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = el('textarea', { className: 'ext-sr', 'aria-hidden': 'true', tabindex: '-1' });
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

export function iconButton(iconName, label, props = {}) {
  return el('button', { type: 'button', ...props }, icon(iconName), el('span', {}, label));
}

export function external(href, label, props = {}) {
  return el('a', {
    ...props,
    href,
    target: '_blank',
    rel: 'noopener noreferrer',
    'aria-label': `${label} (opens in a new tab)`,
  }, label);
}

export function statusLight(variant, label) {
  return el('span', { className: `ext-status is-${variant}` }, el('i', { 'aria-hidden': 'true' }), label);
}

export function searchField({ value, label, placeholder, onInput, key }) {
  return el('nx-search', {
    key,
    variant: 'field',
    size: 'm',
    label,
    placeholder,
    props: { value },
    onInput: (e) => onInput(e.target.value),
  });
}

export function picker({ items, value, label, onChange, key }) {
  return el('div', { className: 'ext-picker-wrap' },
    el('nx-picker', {
      key,
      variant: 'field',
      size: 'm',
      'aria-label': label,
      props: { items, value },
      onChange: (e) => onChange(e.detail.value),
    }));
}

export function segmented({ label, items, value, onChange, key, size = 'sm' }) {
  return el('nx-segmented-btn', {
    key,
    size,
    props: { label, items, value },
    onChange: (e) => onChange(e.detail.value),
  });
}

export function toggle({ label, checked, onChange, key }) {
  return el('nx-switch', {
    key,
    size: 'sm',
    props: { label, checked },
    onChange: (e) => onChange(e.detail.checked),
  });
}

export function menu({ label, items, onSelect, key }) {
  return el('nx-menu', {
    key,
    props: { items },
    onSelect: (e) => setTimeout(() => onSelect(e.detail.id)),
  }, el('button', {
    type: 'button',
    slot: 'trigger',
    className: 'nx-action-btn-icon nx-btn-sm',
    'aria-label': label,
    title: label,
  }, icon('more')));
}

/** Checks whether any shared popover control inside root is open. */
export function popoverOpen(root) {
  return [...root.querySelectorAll('nx-picker, nx-menu')].some((node) => node.open);
}

export function captureFocus(root) {
  const active = document.activeElement;
  if (!active || !root.contains(active)) return null;
  const target = active.closest('[data-key]');
  if (!target) return null;
  const input = active.shadowRoot?.querySelector('input, textarea') ?? active;
  return {
    key: target.dataset.key,
    start: typeof input.selectionStart === 'number' ? input.selectionStart : null,
    end: typeof input.selectionEnd === 'number' ? input.selectionEnd : null,
  };
}

export function restoreFocus(root, snapshot) {
  if (!snapshot?.key) return;
  const target = root.querySelector(`[data-key="${CSS.escape(snapshot.key)}"]`);
  if (!target) return;
  const apply = () => {
    target.focus({ preventScroll: true });
    const input = target.shadowRoot?.querySelector('input, textarea') ?? target;
    if (typeof snapshot.start === 'number' && typeof input.setSelectionRange === 'function') {
      input.setSelectionRange(snapshot.start, snapshot.end ?? snapshot.start);
    }
  };
  if (target.updateComplete) target.updateComplete.then(apply);
  else apply();
}
