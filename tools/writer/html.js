/**
 * Small HTML reader for page copy. Pure and Node-testable: no DOM, no dependencies.
 *
 * It turns a page (or one block of it) into an ordered list of text blocks (headings,
 * paragraphs, list items, button labels) and writes new text back by changing text nodes
 * only, so tags, links and attributes stay exactly as they were.
 */
import { diffSequences, normToken, tokenize } from './diff.js';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const SKIP = new Set(['script', 'style', 'template', 'noscript', 'svg', 'select', 'textarea', 'head', 'title',
  'iframe', 'object', 'video', 'audio', 'canvas']);
const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
const CLOSES_P = new Set(['address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', ...HEADINGS, 'header', 'hr', 'main', 'nav', 'ol', 'p', 'pre',
  'section', 'table', 'ul']);
const BLOCK = new Set([...CLOSES_P, 'body', 'caption', 'dd', 'dialog', 'dt', 'html', 'li', 'summary', 'tbody',
  'td', 'tfoot', 'th', 'thead', 'tr']);
// Page and section metadata are settings, not copy.
const SKIP_CLASSES = new Set(['metadata', 'section-metadata']);

/** Attributes Workspace adds to the live document; never sent back (as in ew-image-studio replace.js). */
export const INSTRUMENTATION = ['data-block-index', 'data-prose-index', 'data-image-index', 'data-image-version',
  'data-cursor-remote', 'data-cursor-remote-color'];

const ENTITIES = {
  amp: '&',
lt: '<',
gt: '>',
quot: '"',
apos: "'",
nbsp: '\u00a0',
rsquo: '\u2019',
lsquo: '\u2018',
  rdquo: '\u201d',
ldquo: '\u201c',
mdash: '\u2014',
ndash: '\u2013',
hellip: '\u2026',
copy: '\u00a9',
  reg: '\u00ae',
trade: '\u2122',
eacute: '\u00e9',
};

export function decodeEntities(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? match;
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

const escapeText = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const normalize = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

// Comments, doctypes, end tags (tag name) and start tags (tag name, attributes).
const TAG_SOURCE = [
  /<!--[\s\S]*?(?:-->|$)/, /<![^>]*>?/, /<\?[^>]*>?/, /<\/([a-zA-Z][\w:-]*)\s*>/,
  /<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/,
].map((r) => r.source).join('|');

function lex(html) {
  const re = new RegExp(TAG_SOURCE, 'g');
  const tokens = [];
  let lower = null;
  let last = 0;
  let m = re.exec(html);
  while (m) {
    if (m.index > last) tokens.push({ type: 'text', raw: html.slice(last, m.index) });
    const [raw, endTag, startTag, attrs = ''] = m;
    if (endTag) {
      tokens.push({ type: 'end', raw, tag: endTag.toLowerCase() });
    } else if (startTag) {
      const tag = startTag.toLowerCase();
      tokens.push({ type: 'start', raw, tag, attrs, selfClosing: /\/\s*$/.test(attrs) });
      if (RAW_TEXT.has(tag)) {
        lower ??= html.toLowerCase();
        const close = lower.indexOf(`</${tag}`, re.lastIndex);
        const stop = close === -1 ? html.length : close;
        if (stop > re.lastIndex) tokens.push({ type: 'raw', raw: html.slice(re.lastIndex, stop) });
        re.lastIndex = stop;
      }
    } else {
      tokens.push({ type: 'other', raw });
    }
    last = re.lastIndex;
    m = re.exec(html);
  }
  if (last < html.length) tokens.push({ type: 'text', raw: html.slice(last) });
  return tokens;
}

function build(tokens) {
  const root = { type: 'el', tag: '#root', attrs: '', start: -1, close: tokens.length, children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  const pop = (at) => { stack.pop().close = at; };
  tokens.forEach((t, i) => {
    if (t.type === 'text') {
      top().children.push({ type: 'text', token: i });
    } else if (t.type === 'start') {
      if (top().tag === 'p' && CLOSES_P.has(t.tag)) pop(i - 1);
      if (top().tag === 'li' && t.tag === 'li') pop(i - 1);
      const el = { type: 'el', tag: t.tag, attrs: t.attrs, start: i, close: i, children: [] };
      top().children.push(el);
      if (!VOID.has(t.tag) && !t.selfClosing) stack.push(el);
    } else if (t.type === 'end') {
      const at = stack.findLastIndex((el) => el.tag === t.tag);
      if (at > 0) {
        while (stack.length > at + 1) pop(i - 1);
        pop(i);
      }
    }
  });
  while (stack.length > 1) pop(tokens.length - 1);
  return root;
}

function attr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, 'i').exec(attrs ?? '');
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
}

const firstClass = (el) => (attr(el.attrs, 'class') ?? '').trim().split(/\s+/)[0].toLowerCase();
const skipped = (el) => SKIP.has(el.tag) || SKIP_CLASSES.has(firstClass(el));

/** Collects an element's inline text (descending into links, emphasis…) and its nested block children. */
function gather(el, pieces, nested) {
  el.children.filter((c) => c.type === 'text' || !skipped(c)).forEach((c) => {
    if (c.type === 'text') pieces.push({ token: c.token });
    else if (c.tag === 'br') pieces.push({ br: true });
    else if (BLOCK.has(c.tag)) nested.push(c);
    else gather(c, pieces, nested);
  });
}

function pieceStrings(pieces, tokens) {
  return pieces.map((p) => (p.br ? { owner: null, str: ' ' } : { owner: p.token, str: decodeEntities(tokens[p.token].raw) }));
}

const containerText = (c, tokens) => normalize(pieceStrings(c.pieces, tokens).map((s) => s.str).join(''));

function walk(el, segment, ctx) {
  const seg = ctx.segOf.has(el) ? ctx.segOf.get(el) : segment;
  const pieces = [];
  const nested = [];
  gather(el, pieces, nested);
  const container = { el, pieces, segment: seg };
  if (containerText(container, ctx.tokens)) ctx.out.push(container);
  nested.forEach((child) => walk(child, seg, ctx));
}

function analyze(html) {
  const tokens = lex(String(html ?? ''));
  const root = build(tokens);
  const marked = [];
  (function find(el) {
    el.children.forEach((c) => {
      if (c.type !== 'el') return;
      const order = attr(c.attrs, 'data-block-index');
      if (order !== null && /^\s*\d+\s*$/.test(order)) marked.push({ el: c, order: Number(order) });
      find(c);
    });
  }(root));
  marked.sort((a, b) => a.order - b.order);
  const segments = marked.map((s) => s.el);
  const ctx = { tokens, segOf: new Map(segments.map((el, i) => [el, i])), out: [] };
  walk(root, null, ctx);
  return { tokens, segments, containers: ctx.out };
}

/** EDS buttons: a paragraph holding only a link, optionally wrapped in <strong> or <em>. */
function isButton(p, tokens) {
  const solid = (n) => n.children.filter((c) => c.type === 'el' || /\S/.test(tokens[c.token].raw));
  let kids = solid(p);
  while (kids.length === 1 && kids[0].type === 'el' && ['strong', 'em'].includes(kids[0].tag)) kids = solid(kids[0]);
  return kids.length === 1 && kids[0].type === 'el' && kids[0].tag === 'a';
}

function kindOf({ el }, tokens) {
  if (HEADINGS.includes(el.tag)) return 'heading';
  if (el.tag === 'li') return 'list item';
  if (el.tag === 'p') return isButton(el, tokens) ? 'button' : 'paragraph';
  return 'text';
}

/**
 * Ordered text blocks: [{ index, position, segment, kind, tag, text }]. `position` is the block's
 * place in the whole page and `segment` the Workspace block (data-block-index order) holding it.
 * With `blockIndex`, only the text blocks inside that Workspace block are returned.
 */
export function extractBlocks(html, { blockIndex = null } = {}) {
  const { tokens, segments, containers } = analyze(html);
  const all = containers.map((c, position) => ({
    position, segment: c.segment, kind: kindOf(c, tokens), tag: c.el.tag, text: containerText(c, tokens),
  }));
  const scoped = blockIndex === null ? all : all.filter((b) => b.segment === blockIndex);
  return {
    blocks: scoped.map((b, index) => ({ index, ...b })),
    segments: segments.map((el, index) => ({ index, name: firstClass(el) || el.tag })),
  };
}

function units(strings) {
  const out = [];
  strings.forEach(({ owner, str }) => {
    tokenize(str).forEach((part) => {
      const ws = /^\s+$/.test(part);
      const last = out[out.length - 1];
      if (last && last.ws === ws) last.frags.push({ owner, str: part });
      else out.push({ ws, frags: [{ owner, str: part }] });
    });
  });
  return out.map((u) => ({ ...u, text: u.ws ? ' ' : u.frags.map((f) => f.str).join('') }));
}

/**
 * New raw text for each text node of one block, so the block reads `newText`. Unchanged words stay
 * in their node (inside their link or emphasis); a replacement goes where the words it replaces were.
 */
function rewritePieces(pieces, tokens, newText) {
  const strings = pieceStrings(pieces, tokens);
  const all = units(strings);
  let lo = 0;
  while (lo < all.length && all[lo].ws) lo += 1;
  let hi = all.length;
  while (hi > lo && all[hi - 1].ws) hi -= 1;
  const mid = all.slice(lo, hi);
  const next = tokenize(normalize(newText)).map(normToken);
  const out = new Map();
  const original = new Map();
  strings.forEach(({ owner, str }) => {
    if (owner === null) return;
    out.set(owner, '');
    original.set(owner, (original.get(owner) ?? '') + str);
  });
  let lastOwner = null;
  let delOwner = null;
  let pending = '';
  const put = (owner, str) => {
    if (owner === null) return;
    out.set(owner, out.get(owner) + pending + str);
    pending = '';
    lastOwner = owner;
  };
  const keep = (unit) => unit.frags.forEach((f) => put(f.owner, f.str));
  all.slice(0, lo).forEach(keep);
  diffSequences(mid.map((u) => u.text), next).forEach((op) => {
    if (op.type === 'same') {
      delOwner = null;
      keep(mid[op.a]);
    } else if (op.type === 'del') {
      delOwner ??= mid[op.a].frags.find((f) => f.owner !== null)?.owner ?? null;
    } else if ((delOwner ?? lastOwner) === null) {
      pending += next[op.b];
    } else {
      put(delOwner ?? lastOwner, next[op.b]);
    }
  });
  all.slice(hi).forEach(keep);
  if (pending) {
    const first = [...out.keys()][0];
    out.set(first, pending + out.get(first));
  }
  const changed = new Map();
  out.forEach((text, owner) => {
    if (text !== original.get(owner)) changed.set(owner, escapeText(text));
  });
  return changed;
}

function changedError(message = 'The text changed since it was read.') {
  const err = new Error(message);
  err.code = 'changed';
  return err;
}

function applyToTokens({ tokens, containers }, changes) {
  const raws = tokens.map((t) => t.raw);
  changes.forEach(({ position, before, after }) => {
    const c = containers[position];
    if (!c || (before !== undefined && containerText(c, tokens) !== normalize(before))) throw changedError();
    rewritePieces(c.pieces, tokens, after).forEach((raw, i) => { raws[i] = raw; });
  });
  return raws;
}

/** The whole HTML with new text in the given blocks: changes = [{ position, before?, after }]. */
export function applyTextChanges(html, changes) {
  return applyToTokens(analyze(html), changes).join('');
}

function stripInstrumentation(tag) {
  const names = INSTRUMENTATION.join('|');
  return tag.replace(new RegExp(`\\s+(?:${names})(?:\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s"'=<>\`]+))?(?=[\\s/>])`, 'gi'), '');
}

/**
 * The Workspace block `segment` as HTML, with new text in the given text blocks and Workspace's
 * own instrumentation attributes removed: what sendHTML(html, { replace: true }) should receive.
 * Throws (code 'changed') when the block or its text is no longer what the changes were made from.
 */
export function blockHtml(html, segment, changes = []) {
  const analysis = analyze(html);
  const el = analysis.segments[segment];
  if (!el) throw changedError('The block is no longer on the page.');
  if (changes.some((c) => analysis.containers[c.position]?.segment !== segment)) throw changedError();
  const raws = applyToTokens(analysis, changes);
  for (let i = el.start; i <= el.close; i += 1) {
    if (analysis.tokens[i].type === 'start') raws[i] = stripInstrumentation(raws[i]);
  }
  return raws.slice(el.start, el.close + 1).join('');
}

/** Swaps Workspace block `segment` for `replacement`, keeping its data-block-index (demo editor). */
export function replaceSegmentHtml(html, segment, replacement) {
  const { tokens, segments } = analyze(html);
  const el = segments[segment];
  if (!el) return html;
  const order = attr(el.attrs, 'data-block-index');
  const tagged = String(replacement).replace(/^(\s*<[a-zA-Z][\w:-]*)/, `$1 data-block-index="${order}"`);
  const join = (list) => list.map((t) => t.raw).join('');
  return join(tokens.slice(0, el.start)) + tagged + join(tokens.slice(el.close + 1));
}

/** Plain text of a page (its <main> when there is one), one text block per line. */
export function htmlToText(html) {
  const source = String(html ?? '');
  const main = /<main[\s>][\s\S]*<\/main>/i.exec(source);
  return extractBlocks(main ? main[0] : source).blocks.map((b) => b.text).join('\n');
}
